// Noise can carry the storm's leading side well past its authored lobes, where scraps break off over the white bank
const STORM_LEADING_EDGE: f32 = -1.0;

// Shape lost per unit of distance beyond the leading edge, so the billows end there without a cut face
const STORM_LEADING_FALLOFF: f32 = 4.0;

// Storm shape indices address the same center and radius variation at every voxel
var<workgroup> lobe_variations: array<vec4<f32>, 96>;

fn prepare_lobe_variations(lane: u32) {
  for (var slot = lane; slot < 96u; slot += 64u) {
    let index = i32(slot);
    // Separate salts keep center and radius variation independent for every authored lobe
    let random = hash_cell3(vec3<i32>(index, index * 7 + 3, index * 13 + 11), 0xa511e9b3u);
    let radius_scale = 0.955 + 0.09 * hash_cell(
      vec3<i32>(index * 17 + 5, index * 3 + 19, index * 11 + 7),
      0x63d83595u,
    );
    lobe_variations[slot] = vec4<f32>(random, radius_scale);
  }
}

fn seeded_lobe(
  position: vec3<f32>,
  center: vec3<f32>,
  radii: vec3<f32>,
  index: i32,
  jitter: vec3<f32>,
) -> f32 {
  let variation = lobe_variations[index];
  let center_jitter = (variation.xyz - 0.5) * jitter;

  return ellipsoid(position, center + center_jitter, radii * variation.w);
}

// The storm profile anchors a broad shelf to a taller right-hand crown
fn storm_macro_cloud(position: vec3<f32>) -> f32 {
  var field = seeded_lobe(position, vec3<f32>(0.06, -0.43, 0.06), vec3<f32>(1.2, 0.25, 0.72), 20, vec3<f32>(0.045, 0.03, 0.06));
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.59, -0.16, 0.03), vec3<f32>(0.59, 0.39, 0.56), 21, vec3<f32>(0.05, 0.04, 0.07)), 0.14);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.12, -0.01, -0.03), vec3<f32>(0.72, 0.52, 0.63), 22, vec3<f32>(0.05, 0.04, 0.07)), 0.15);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.38, 0.14, 0.05), vec3<f32>(0.69, 0.55, 0.62), 23, vec3<f32>(0.05, 0.04, 0.07)), 0.15);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.7, 0.0, 0.02), vec3<f32>(0.5, 0.42, 0.52), 24, vec3<f32>(0.045, 0.035, 0.06)), 0.13);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.3, 0.54, 0.03), vec3<f32>(0.54, 0.48, 0.54), 25, vec3<f32>(0.045, 0.035, 0.06)), 0.14);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.56, 0.79, 0.02), vec3<f32>(0.48, 0.31, 0.48), 26, vec3<f32>(0.04, 0.03, 0.05)), 0.12);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.78, 0.64, 0.0), vec3<f32>(0.5, 0.27, 0.47), 27, vec3<f32>(0.04, 0.03, 0.05)), 0.11);

  return field;
}

fn storm_density_billows(position: vec3<f32>) -> f32 {
  var field = seeded_lobe(position, vec3<f32>(-0.75, -0.23, -0.53), vec3<f32>(0.35, 0.29, 0.26), 60, vec3<f32>(0.055, 0.04, 0.065));
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.54, 0.1, -0.68), vec3<f32>(0.38, 0.4, 0.27), 61, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.27, 0.44, -0.5), vec3<f32>(0.36, 0.41, 0.29), 62, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.04, 0.64, -0.63), vec3<f32>(0.33, 0.32, 0.25), 63, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.33, 0.48, -0.48), vec3<f32>(0.36, 0.39, 0.29), 64, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.58, 0.27, -0.66), vec3<f32>(0.35, 0.36, 0.26), 65, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.8, -0.07, -0.52), vec3<f32>(0.31, 0.3, 0.25), 66, vec3<f32>(0.05, 0.035, 0.06)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.59, -0.35, -0.66), vec3<f32>(0.41, 0.23, 0.25), 67, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.2, -0.31, -0.5), vec3<f32>(0.4, 0.25, 0.28), 68, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.2, -0.32, -0.7), vec3<f32>(0.39, 0.24, 0.24), 69, vec3<f32>(0.055, 0.04, 0.065)), 0.035);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.58, -0.29, -0.51), vec3<f32>(0.36, 0.24, 0.27), 70, vec3<f32>(0.05, 0.035, 0.06)), 0.035);

  // Sparse front cells expose illuminated tiers while the shelf remains one mass
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.55, 0.32, -0.91), vec3<f32>(0.26, 0.28, 0.19), 71, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.2, 0.55, -0.94), vec3<f32>(0.25, 0.26, 0.19), 72, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.18, 0.58, -0.91), vec3<f32>(0.25, 0.26, 0.19), 73, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.48, 0.38, -0.93), vec3<f32>(0.24, 0.26, 0.19), 74, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.68, 0.08, -0.9), vec3<f32>(0.22, 0.24, 0.18), 75, vec3<f32>(0.04, 0.03, 0.05)), 0.022);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.38, -0.08, -0.95), vec3<f32>(0.27, 0.22, 0.19), 76, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.18, -0.05, -0.94), vec3<f32>(0.27, 0.22, 0.19), 77, vec3<f32>(0.04, 0.03, 0.05)), 0.024);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.67, 0.08, -1.0), vec3<f32>(0.2, 0.22, 0.16), 78, vec3<f32>(0.035, 0.028, 0.045)), 0.016);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.38, 0.42, -1.02), vec3<f32>(0.21, 0.22, 0.16), 79, vec3<f32>(0.035, 0.028, 0.045)), 0.016);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(-0.02, 0.63, -1.0), vec3<f32>(0.21, 0.21, 0.16), 80, vec3<f32>(0.035, 0.028, 0.045)), 0.016);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.34, 0.54, -1.03), vec3<f32>(0.21, 0.22, 0.16), 81, vec3<f32>(0.035, 0.028, 0.045)), 0.016);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.61, 0.28, -1.0), vec3<f32>(0.2, 0.21, 0.16), 82, vec3<f32>(0.035, 0.028, 0.045)), 0.016);
  field = smooth_max(field, seeded_lobe(position, vec3<f32>(0.7, -0.11, -0.98), vec3<f32>(0.18, 0.2, 0.15), 83, vec3<f32>(0.035, 0.028, 0.045)), 0.015);

  return field;
}

fn profile_build_base(
  position: vec3<f32>,
  seed_offset: vec3<f32>,
) -> vec4<f32> {
  // Cache coverage and three noise bands so the synthesis pass can erode without recomputing them
  var point = position;

  // Independent salts keep warp axes and frequency bands decorrelated within one cloud seed
  let procedural_warp = vec3<f32>(
    value_noise(point * 1.32 + seed_offset + vec3<f32>(2.1, 7.3, 1.7), 0x19f913afu),
    value_noise(point * 1.28 + seed_offset + vec3<f32>(8.7, 2.4, 5.9), 0xb5297a4du),
    value_noise(point * 1.36 + seed_offset + vec3<f32>(4.3, 9.1, 3.2), 0x68e31da4u),
  ) - 0.5;
  point += procedural_warp * vec3<f32>(0.3, 0.22, 0.28);

  let value_perlin = fbm(point * 1.96 + seed_offset, 0x1b56c4e9u, 5);
  let gradient_perlin = gradient_fbm(point * 1.8 + seed_offset, 0x1b56c4e9u, 5);
  let perlin = mix(value_perlin, gradient_perlin, 0.34);
  let low_cell_a = 1.0 - low_frequency_worley(point * 2.45 + seed_offset.zxy, 0x94d049bbu);
  let low_cell_b = 1.0 - low_frequency_worley(point * 4.9 + seed_offset.yxz, 0xed5ad4bbu);
  let low_cell_c = 1.0 - low_frequency_worley(point * 9.8 + seed_offset.xzy + vec3<f32>(3.1, 7.7, 5.3), 0x369dea0fu);
  let low_frequency_fbm = low_cell_a * 0.625 + low_cell_b * 0.25 + low_cell_c * 0.125;
  let perlin_worley = remap01(perlin, -(1.0 - low_frequency_fbm), 1.0);

  let shape_position = point * vec3<f32>(1.17, 1.025, 1.16);
  var macro_field = storm_macro_cloud(shape_position);
  macro_field += (perlin - 0.5) * 1.65;
  macro_field += (low_cell_a - 0.5) * 0.5;
  macro_field += (low_cell_b - 0.5) * 0.38;
  macro_field += (low_cell_c - 0.5) * 0.09;
  macro_field -= STORM_LEADING_FALLOFF * max(0.0, STORM_LEADING_EDGE - shape_position.x);

  let coverage = smoothstep(-0.035, 0.17, macro_field);
  var final_coverage = 0.0;

  if (coverage > 0.0) {
    var billow_field = storm_density_billows(shape_position);
    billow_field += (perlin - 0.5) * 0.42;
    billow_field += (low_cell_b - 0.5) * 0.22;
    let billow_coverage = smoothstep(-0.12, 0.08, billow_field);
    let core_breakup = mix(0.58, 1.0, smoothstep(0.2, 0.72, perlin_worley));
    let recessed_core = coverage * smoothstep(-0.5, -0.03, shape_position.z) * core_breakup;
    let sculpted_surface = coverage * billow_coverage;
    final_coverage = max(recessed_core * 0.84, sculpted_surface);
  }

  let high_frequency_fbm = high_frequency_noise(
    point,
    seed_offset,
    final_coverage,
    perlin_worley,
    low_frequency_fbm,
  );

  return vec4<f32>(final_coverage, perlin_worley, low_frequency_fbm, high_frequency_fbm);
}

fn profile_synthesize_density(
  coordinate: vec3<i32>,
  dimensions: vec3<u32>,
  center: vec4<f32>,
) -> f32 {
  // A small six-neighbor blur closes voxel cracks without softening the authored front tiers
  let neighbor_macro = (
    load_base(coordinate + vec3<i32>(1, 0, 0), dimensions).r +
    load_base(coordinate - vec3<i32>(1, 0, 0), dimensions).r +
    load_base(coordinate + vec3<i32>(0, 1, 0), dimensions).r +
    load_base(coordinate - vec3<i32>(0, 1, 0), dimensions).r +
    load_base(coordinate + vec3<i32>(0, 0, 1), dimensions).r +
    load_base(coordinate - vec3<i32>(0, 0, 1), dimensions).r
  ) / 6.0;
  let coverage = blended_coverage(center.r, neighbor_macro);
  let perlin_worley = center.g;
  let low_frequency_fbm = center.b;
  let high_frequency_fbm = center.a;
  let base_cloud = remap01(perlin_worley, -(1.0 - low_frequency_fbm), 1.0);
  let covered_cloud = remap01(base_cloud, 1.0 - coverage * 0.62, 1.0) * coverage;
  let height = (f32(coordinate.y) + 0.5) / f32(dimensions.y);
  let high_frequency_modifier = mix(high_frequency_fbm, 1.0 - high_frequency_fbm, saturate(height * 9.0));
  let surface_weight = 1.0 - smoothstep(0.52, 0.92, covered_cloud);

  // Concentrate erosion near the surface and underside while protecting the dense storm core
  let underside_weight = mix(1.18, 0.88, smoothstep(0.08, 0.58, height));
  let medium_erosion = pow(1.0 - low_frequency_fbm, 1.18) * surface_weight * 0.095;
  let detailed_cloud = covered_cloud - medium_erosion - high_frequency_modifier * surface_weight * 0.4 * underside_weight;
  var density = smoothstep(0.03, 0.22, detailed_cloud);
  density *= mix(0.54, 1.0, covered_cloud);
  density = max(density, smoothstep(0.64, 0.9, covered_cloud) * 0.1);
  let bottom_fade = smoothstep(0.035, 0.12, height);
  let top_fade = 1.0 - smoothstep(0.95, 0.995, height);
  let shaped_density = saturate(density * bottom_fade * top_fade);

  // The full unorm range keeps thin cloud edges free of visible density steps
  return smoothstep(0.03, 0.22, shaped_density);
}
