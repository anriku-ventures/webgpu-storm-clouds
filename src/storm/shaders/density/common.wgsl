// This file synthesizes hero cloud density once when the renderer starts

struct GenerationParams {
  seed: f32,
};

@group(0) @binding(0) var<uniform> generation: GenerationParams;

fn saturate(value: f32) -> f32 {
  return clamp(value, 0.0, 1.0);
}

fn remap01(value: f32, lower: f32, upper: f32) -> f32 {
  return saturate((value - lower) / max(upper - lower, 0.0001));
}

// The lowbias32 finalizer keeps density generation deterministic without another texture
fn hash_u32(value: u32) -> u32 {
  var state = value;
  state ^= state >> 16u;
  state *= 0x7feb352du;
  state ^= state >> 15u;
  state *= 0x846ca68bu;
  state ^= state >> 16u;

  return state;
}

fn generation_seed() -> u32 {
  return u32(fract(generation.seed) * 4000000000.0);
}

// A golden-ratio step and MurmurHash3 multipliers stop grid coordinates from aliasing by axis
fn hash_cell(cell: vec3<i32>, salt: u32) -> f32 {
  let mixed = (bitcast<u32>(cell.x) * 0x9e3779b9u) ^
    (bitcast<u32>(cell.y) * 0x85ebca6bu) ^
    (bitcast<u32>(cell.z) * 0xc2b2ae35u) ^
    generation_seed() ^ salt;

  return f32(hash_u32(mixed)) * (1.0 / 4294967295.0);
}

// Fixed domain separators derive three independent values from the same grid cell
fn hash_cell3(cell: vec3<i32>, salt: u32) -> vec3<f32> {
  return vec3<f32>(
    hash_cell(cell, salt + 0x68bc21ebu),
    hash_cell(cell, salt + 0x02e5be93u),
    hash_cell(cell, salt + 0x967a889bu),
  );
}

fn quintic(value: vec3<f32>) -> vec3<f32> {
  return value * value * value * (value * (value * 6.0 - 15.0) + 10.0);
}

// Smooth corner interpolation avoids grid seams in the generated volume
fn value_noise(position: vec3<f32>, salt: u32) -> f32 {
  let cell = vec3<i32>(floor(position));
  let local = fract(position);
  let blend = quintic(local);
  let n000 = hash_cell(cell + vec3<i32>(0, 0, 0), salt);
  let n100 = hash_cell(cell + vec3<i32>(1, 0, 0), salt);
  let n010 = hash_cell(cell + vec3<i32>(0, 1, 0), salt);
  let n110 = hash_cell(cell + vec3<i32>(1, 1, 0), salt);
  let n001 = hash_cell(cell + vec3<i32>(0, 0, 1), salt);
  let n101 = hash_cell(cell + vec3<i32>(1, 0, 1), salt);
  let n011 = hash_cell(cell + vec3<i32>(0, 1, 1), salt);
  let n111 = hash_cell(cell + vec3<i32>(1, 1, 1), salt);
  let lower = mix(mix(n000, n100, blend.x), mix(n010, n110, blend.x), blend.y);
  let upper = mix(mix(n001, n101, blend.x), mix(n011, n111, blend.x), blend.y);

  return mix(lower, upper, blend.z);
}

fn gradient_direction(cell: vec3<i32>, salt: u32) -> vec3<f32> {
  let random = hash_cell3(cell, salt) * 2.0 - 1.0;

  return normalize(random + vec3<f32>(0.001, 0.002, 0.003));
}

fn local_gradient_corners(cell: vec3<i32>, salt: u32) -> array<vec3<f32>, 8> {
  return array<vec3<f32>, 8>(
    gradient_direction(cell + vec3<i32>(0, 0, 0), salt),
    gradient_direction(cell + vec3<i32>(1, 0, 0), salt),
    gradient_direction(cell + vec3<i32>(0, 1, 0), salt),
    gradient_direction(cell + vec3<i32>(1, 1, 0), salt),
    gradient_direction(cell + vec3<i32>(0, 0, 1), salt),
    gradient_direction(cell + vec3<i32>(1, 0, 1), salt),
    gradient_direction(cell + vec3<i32>(0, 1, 1), salt),
    gradient_direction(cell + vec3<i32>(1, 1, 1), salt),
  );
}

fn gradient_noise(position: vec3<f32>, salt: u32) -> f32 {
  let cell = vec3<i32>(floor(position));
  let local = fract(position);
  let blend = quintic(local);
  let corners = gradient_corners(position, cell, salt);
  let n000 = dot(corners[0], local);
  let n100 = dot(corners[1], local - vec3<f32>(1.0, 0.0, 0.0));
  let n010 = dot(corners[2], local - vec3<f32>(0.0, 1.0, 0.0));
  let n110 = dot(corners[3], local - vec3<f32>(1.0, 1.0, 0.0));
  let n001 = dot(corners[4], local - vec3<f32>(0.0, 0.0, 1.0));
  let n101 = dot(corners[5], local - vec3<f32>(1.0, 0.0, 1.0));
  let n011 = dot(corners[6], local - vec3<f32>(0.0, 1.0, 1.0));
  let n111 = dot(corners[7], local - vec3<f32>(1.0, 1.0, 1.0));
  let lower = mix(mix(n000, n100, blend.x), mix(n010, n110, blend.x), blend.y);
  let upper = mix(mix(n001, n101, blend.x), mix(n011, n111, blend.x), blend.y);

  return saturate(0.5 + mix(lower, upper, blend.z) * 0.78);
}

// Rotating octaves prevents repeated axis-aligned features
fn rotate_noise(position: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    0.8 * position.y + 0.6 * position.z,
    -0.8 * position.x + 0.36 * position.y - 0.48 * position.z,
    -0.6 * position.x - 0.48 * position.y + 0.64 * position.z,
  );
}

fn fbm(position: vec3<f32>, salt: u32, octaves: i32) -> f32 {
  var point = position;
  var amplitude = 0.5;
  var total = 0.0;
  var weight = 0.0;

  for (var octave = 0; octave < 5; octave += 1) {
    if (octave >= octaves) {
      break;
    }

    // Golden-ratio step so that every octave gets a distinct deterministic noise domain
    total += value_noise(point, salt + u32(octave) * 0x9e3779b9u) * amplitude;
    weight += amplitude;
    point = rotate_noise(point) * 2.03 + vec3<f32>(7.1, 3.7, 5.3);
    amplitude *= 0.5;
  }

  return total / max(weight, 0.0001);
}

fn gradient_fbm(position: vec3<f32>, salt: u32, octaves: i32) -> f32 {
  var point = position;
  var amplitude = 0.5;
  var total = 0.0;
  var weight = 0.0;

  for (var octave = 0; octave < 5; octave += 1) {
    if (octave >= octaves) {
      break;
    }

    // Golden-ratio step so that every octave gets a distinct deterministic noise domain
    total += gradient_noise(point, salt + u32(octave) * 0x9e3779b9u) * amplitude;
    weight += amplitude;
    point = rotate_noise(point) * 2.03 + vec3<f32>(7.1, 3.7, 5.3);
    amplitude *= 0.5;
  }

  return total / max(weight, 0.0001);
}

fn worley_distance_squared(
  cell: vec3<i32>,
  local: vec3<f32>,
  neighbor: vec3<i32>,
  salt: u32,
) -> f32 {
  let feature = vec3<f32>(neighbor) + hash_cell3(cell + neighbor, salt);
  let delta = feature - local;

  return dot(delta, delta);
}

fn worley(position: vec3<f32>, salt: u32) -> f32 {
  let cell = vec3<i32>(floor(position));
  let local = fract(position);
  let side = select(vec3<i32>(-1), vec3<i32>(1), local >= vec3<f32>(0.5));
  let lower = local * local;
  let upper = (1.0 - local) * (1.0 - local);
  let near = min(lower, upper);
  let far = max(lower, upper);
  let tolerance = 0.000001;

  // Squared distances above 0.72 saturate to one after the final scale
  var closest = 0.72;

  // Visit the current cell, then the nearer and farther cells along each axis
  for (var z = 0; z < 3; z += 1) {
    let dz = select(0, select(-side.z, side.z, z == 1), z != 0);
    let plane_distance = select(0.0, select(far.z, near.z, z == 1), z != 0);

    if (plane_distance > closest + tolerance) {
      continue;
    }

    for (var y = 0; y < 3; y += 1) {
      let dy = select(0, select(-side.y, side.y, y == 1), y != 0);
      let row_distance = plane_distance + select(0.0, select(far.y, near.y, y == 1), y != 0);

      if (row_distance > closest + tolerance) {
        continue;
      }

      // Both nearby x cells tighten the bound before the far cell needs a hash
      for (var x = 0; x < 2; x += 1) {
        closest = min(
          closest,
          worley_distance_squared(cell, local, vec3<i32>(x * side.x, dy, dz), salt),
        );
      }

      if (row_distance + far.x <= closest + tolerance) {
        closest = min(
          closest,
          worley_distance_squared(cell, local, vec3<i32>(-side.x, dy, dz), salt),
        );
      }
    }
  }

  return saturate(sqrt(closest) * 1.18);
}

// Smooth unions keep art-directed lobes connected without hard seams
fn smooth_max(first: f32, second: f32, radius: f32) -> f32 {
  let blend_radius = max(radius * 0.38, 0.0001);
  let blend = saturate(0.5 + 0.5 * (first - second) / blend_radius);

  return mix(second, first, blend) + blend_radius * blend * (1.0 - blend);
}

fn ellipsoid(position: vec3<f32>, center: vec3<f32>, radii: vec3<f32>) -> f32 {
  return 1.0 - length((position - center) / radii);
}

// Camera alignment makes authored left and right match their screen-space intent
fn camera_aligned_position(position: vec3<f32>) -> vec3<f32> {
  let screen_right = vec2<f32>(-0.382, 0.924);
  let camera_forward = vec2<f32>(0.924, 0.382);

  return vec3<f32>(
    dot(position.xz, screen_right),
    position.y,
    dot(position.xz, camera_forward),
  );
}

fn blended_coverage(center: f32, neighbor_mean: f32) -> f32 {
  return mix(center, neighbor_mean, 0.1);
}

fn high_frequency_noise(
  point: vec3<f32>,
  seed_offset: vec3<f32>,
  coverage: f32,
  perlin_worley: f32,
  low_frequency_fbm: f32,
) -> f32 {
  // Allow for RGBA8 rounding and assume all six neighbors have full coverage
  let unorm_step = 1.0 / 255.0;
  let maximum_coverage = blended_coverage(min(coverage + unorm_step, 1.0), 1.0);
  let minimum_low_frequency = max(low_frequency_fbm - unorm_step, 0.0);
  let maximum_base_cloud = remap01(
    min(perlin_worley + unorm_step, 1.0),
    minimum_low_frequency - 1.0,
    1.0,
  );

  // Erosion only removes density and neither profile increases coverage beyond this bound
  if (maximum_base_cloud < 1.0 - maximum_coverage) {
    return 0.0;
  }

  let high_cell_a = 1.0 - worley(point * 13.5 + seed_offset.yzx + vec3<f32>(1.7, 5.3, 9.1), 0x7f4a7c15u);
  let high_cell_b = 1.0 - worley(point * 27.0 + seed_offset.zxy + vec3<f32>(8.3, 2.9, 4.7), 0x68e31da4u);
  let high_cell_c = 1.0 - worley(point * 54.0 + seed_offset.xyz + vec3<f32>(6.1, 3.7, 8.9), 0xb5297a4du);

  return high_cell_a * 0.625 + high_cell_b * 0.25 + high_cell_c * 0.125;
}
