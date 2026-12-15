const REFERENCE_BOLT_TOP_Y: f32 = -0.3;
const REFERENCE_BOLT_LENGTH: f32 = 1.62;
const BOLT_ROOT_OVERLAP: f32 = 0.07;
const BRANCH_BEND: f32 = 0.018;
const BRANCH_ROOT_RADIUS: f32 = 0.0031;

// Only noise-derived geometry is cached, cheaper terms are rederived so the march holds less state
struct LightningGeometryContext {
  root_axis_a: vec2<f32>,
  root_axis_b: vec2<f32>,
  root_axis_c: vec2<f32>,
  branch_bends_a: vec3<f32>,
  branch_bends_b: vec3<f32>,
  branch_bends_c: vec3<f32>,
};

fn glow_from_distance(distance_to_source: f32, radius: f32, intensity: f32) -> f32 {
  return pow(radius / max(distance_to_source, 1e-5), intensity);
}

fn smooth_noise_1d(value: f32) -> f32 {
  let cell = floor(value);
  let local = fract(value);
  let blend = local * local * local * (local * (local * 6.0 - 15.0) + 10.0);

  return mix(hash11(cell), hash11(cell + 1.0), blend) * 2.0 - 1.0;
}

fn lightning_fbm(value: f32) -> f32 {
  var total = 0.0;
  var frequency = 0.7;
  var amplitude = 0.09;
  for (var octave = 0; octave < 5; octave += 1) {
    total += smooth_noise_1d(value * frequency) * amplitude;
    frequency *= 2.05;
    amplitude *= 0.5;
  }

  return total;
}

fn bolt_top_y() -> f32 {
  return (REFERENCE_BOLT_TOP_Y + BOLT_ROOT_OVERLAP) * volume_scale().y;
}

fn bolt_length() -> f32 {
  return REFERENCE_BOLT_LENGTH + BOLT_ROOT_OVERLAP;
}

fn lightning_exit(seed: f32) -> vec2<f32> {
  return vec2<f32>(-0.045 + seed * 0.035, 0.015 - seed * 0.025);
}

// Restrained lateral motion keeps the primary channel narrow and mostly vertical
fn main_bolt_axis(normalized_height: f32, shape_time: f32, seed: f32) -> vec2<f32> {
  let bend = vec2<f32>(
    lightning_fbm(shape_time + normalized_height * 4.2),
    lightning_fbm(shape_time * 1.37 - normalized_height * 4.0),
  ) * 0.42;
  let drift = vec2<f32>(0.028, -0.018) * normalized_height;
  let bend_weight = smoothstep(0.075, 0.2, normalized_height);

  return lightning_exit(seed) + (bend + drift) * bend_weight;
}

fn internal_filament_distance(local_position: vec3<f32>, lane: f32) -> f32 {
  let seed = cloud_uniforms.seed;
  let top = 0.42;
  let bottom = -0.58;
  let normalized_height = saturate((top - local_position.y) / (top - bottom));
  let lane_seed = seed * 29.0 + lane * 7.31;
  let random_anchor = hash31(lane_seed);
  let top_anchor =
    vec2<f32>(random_anchor.x - 0.5, random_anchor.z - 0.5) * vec2<f32>(0.52,
      0.36);
  var bottom_anchor = lightning_exit(seed);
  if (lane > 0.5) {
    bottom_anchor += vec2<f32>(lane - 1.5, 1.15 - lane) * vec2<f32>(0.15, 0.1);
  }

  let wiggle = vec2<f32>(
    lightning_fbm(lane_seed + normalized_height * (4.4 + lane * 0.37)),
    lightning_fbm(lane_seed * 1.43 - normalized_height * (4.0 + lane * 0.29)),
  ) * sin(PI * normalized_height) * 0.58;
  let axis = mix(top_anchor, bottom_anchor, normalized_height) + wiggle;
  let lateral_distance = distance(local_position.xz, axis);
  let vertical_distance = max(max(local_position.y - top, bottom - local_position.y), 0.0);

  return length(vec2<f32>(lateral_distance, vertical_distance));
}

// Internal filaments reveal nearby billows without turning the whole storm uniformly bright
fn lightning_emission_at(local_position: vec3<f32>, cloud_flash: f32) -> vec3<f32> {
  if (cloud_flash < 0.001) {
    return vec3<f32>(0.0);
  }

  let filament_mask = smoothstep(-0.56, -0.3, local_position.y) *
    (1.0 - smoothstep(0.2, 0.42, local_position.y));
  var filament_a = 0.0;
  var filament_b = 0.0;
  var filament_c = 0.0;

  // The mask multiplies every filament, so a zero skips all three noise-driven axes
  if (filament_mask > 0.0) {
    filament_a = filament_mask * min(
      glow_from_distance(internal_filament_distance(local_position, 0.0), 0.052, 1.78),
      13.0,
    );
    filament_b = filament_mask * min(
      glow_from_distance(internal_filament_distance(local_position, 1.0), 0.048, 1.82),
      11.0,
    );
    filament_c = filament_mask * min(
      glow_from_distance(internal_filament_distance(local_position, 2.0), 0.045, 1.86),
      10.0,
    );
  }

  let seed = cloud_uniforms.seed;
  let pocket_a = min(glow_from_distance(
    distance(local_position, vec3<f32>(-0.14 + 0.05 * seed, 0.08, -0.08)),
    0.12,
    2.55,
  ), 8.0);
  let pocket_b = min(glow_from_distance(
    distance(local_position, vec3<f32>(0.05 - 0.04 * seed, -0.09, -0.11)),
    0.13,
    2.5,
  ), 8.0);
  let pocket_c = min(glow_from_distance(
    distance(local_position, vec3<f32>(-0.02, -0.26, -0.07 + 0.04 * seed)),
    0.12,
    2.45,
  ), 8.0);
  let local_variation =
    0.72 * filament_a +
    0.46 * filament_b +
    0.35 * filament_c +
    0.62 * pocket_a +
    0.52 * pocket_b +
    0.44 * pocket_c;

  return vec3<f32>(0.18, 0.58, 1.42) * local_variation * cloud_flash * 0.56;
}

fn normalize_xz(value: vec2<f32>) -> vec2<f32> {
  let length_squared = dot(value, value);

  if (length_squared < 1e-6) {
    return vec2<f32>(1.0, 0.0);
  }

  return value * inverseSqrt(length_squared);
}

fn camera_right_xz() -> vec2<f32> {
  return normalize_xz(vec2<f32>(cloud_uniforms.camera_right.x, cloud_uniforms.camera_right.z));
}

fn camera_forward_xz() -> vec2<f32> {
  return normalize_xz(vec2<f32>(cloud_uniforms.camera_forward.x, cloud_uniforms.camera_forward.z));
}

fn branch_direction(
  screen_side: f32,
  depth_bias: f32,
  camera_right: vec2<f32>,
  camera_forward: vec2<f32>,
) -> vec2<f32> {
  return normalize_xz(
    camera_right * screen_side + camera_forward * depth_bias
  );
}

fn sd_segment3(point: vec3<f32>, start: vec3<f32>, end: vec3<f32>) -> f32 {
  let segment = end - start;
  let denominator = max(dot(segment, segment), 1e-6);
  let amount = saturate(dot(point - start, segment) / denominator);

  return length(point - (start + segment * amount));
}

fn bolt_shape_time(state: LightningState) -> f32 {
  return state.event_index * 3.17 + cloud_uniforms.seed * 21.0;
}

fn branch_root(axis: vec2<f32>, root_height: f32) -> vec3<f32> {
  return vec3<f32>(axis.x, bolt_top_y() - root_height * bolt_length(), axis.y);
}

fn branch_point(
  amount: f32,
  root: vec3<f32>,
  vertical_drop: f32,
  lateral_spread: f32,
  screen_direction: vec2<f32>,
  camera_right: vec2<f32>,
  bend: f32,
  bolt_extent: f32,
) -> vec3<f32> {
  let lateral =
    screen_direction * lateral_spread * amount * (0.78 + 0.22 * amount) +
    camera_right * bend;

  return root + vec3<f32>(
    lateral.x,
    -vertical_drop * bolt_extent * amount,
    lateral.y,
  );
}

fn branch_reveal(progress: f32, root_height: f32, vertical_drop: f32) -> f32 {
  return saturate((progress - root_height) / max(vertical_drop, 1e-4));
}

fn branch_bend(reveal: f32, shape_time: f32, branch_seed: f32, segment: f32) -> f32 {
  if (reveal <= segment / 3.0) {
    return 0.0;
  }

  let segment_end = min(reveal, (segment + 1.0) / 3.0);

  return lightning_fbm(shape_time + branch_seed + segment_end * 6.1) *
    sin(PI * segment_end) * BRANCH_BEND;
}

// Bend noise depends only on the frame, so one evaluation per fragment serves every march step
fn branch_bends(
  progress: f32,
  shape_time: f32,
  root_height: f32,
  vertical_drop: f32,
  branch_seed: f32,
) -> vec3<f32> {
  let reveal = branch_reveal(progress, root_height, vertical_drop);

  return vec3<f32>(
    branch_bend(reveal, shape_time, branch_seed, 0.0),
    branch_bend(reveal, shape_time, branch_seed, 1.0),
    branch_bend(reveal, shape_time, branch_seed, 2.0),
  );
}

// Three-segment first-generation branches keep roots attached and endpoints tapered
fn branch_distance(
  local_position: vec3<f32>,
  closest: f32,
  progress: f32,
  root_height: f32,
  root_axis: vec2<f32>,
  vertical_drop: f32,
  lateral_spread: f32,
  screen_direction: vec2<f32>,
  camera_right: vec2<f32>,
  bends: vec3<f32>,
) -> f32 {
  let reveal = branch_reveal(progress, root_height, vertical_drop);

  if (reveal <= 0.0) {
    return closest;
  }

  let bolt_extent = bolt_length();
  let root = branch_root(root_axis, root_height);
  let end_offset = screen_direction * (lateral_spread * reveal);
  let tip = root + vec3<f32>(end_offset.x, -vertical_drop * bolt_extent * reveal, end_offset.y);
  let outside = max(
    max(min(root, tip) - local_position, local_position - max(root, tip)),
    vec3<f32>(0.0),
  );

  // Every segment stays inside this box expanded by its largest bend and radius
  if (length(outside) > closest + BRANCH_BEND + BRANCH_ROOT_RADIUS + 0.00001) {
    return closest;
  }

  // The root has zero bend and adjacent segments share the bend at their joint
  var start_bend = 0.0;
  var distance_to_branch = closest;
  for (var index = 0; index < 3; index += 1) {
    let segment_start = f32(index) / 3.0;

    if (reveal <= segment_start) {
      break;
    }

    let segment_end = min(reveal, f32(index + 1) / 3.0);
    let end_bend = bends[index];
    let start = branch_point(
      segment_start,
      root,
      vertical_drop,
      lateral_spread,
      screen_direction,
      camera_right,
      start_bend,
      bolt_extent,
    );
    let end = branch_point(
      segment_end,
      root,
      vertical_drop,
      lateral_spread,
      screen_direction,
      camera_right,
      end_bend,
      bolt_extent,
    );
    let radius = mix(BRANCH_ROOT_RADIUS, 0.001, 0.5 * (segment_start + segment_end));
    distance_to_branch = min(distance_to_branch, sd_segment3(local_position, start, end) - radius);
    start_bend = end_bend;
  }

  return distance_to_branch;
}

// Three camera-facing branches stay subordinate to the primary channel and cannot recurse
fn bolt_distances(
  local_position: vec3<f32>,
  state: LightningState,
  main_width: f32,
  context: LightningGeometryContext,
) -> vec2<f32> {
  let bolt_extent = bolt_length();
  let local_y = bolt_top_y() - local_position.y;

  if (local_y < 0.0 || local_y > bolt_extent * state.progress) {
    return vec2<f32>(10.0);
  }

  let normalized_height = local_y / bolt_extent;
  let axis = main_bolt_axis(normalized_height, bolt_shape_time(state), cloud_uniforms.seed);
  let radius = mix(0.0032, 0.00145, normalized_height) * main_width;
  let main_distance = length(local_position.xz - axis) - radius;
  let camera_right = camera_right_xz();
  let camera_forward = camera_forward_xz();
  let branch_a = branch_distance(
    local_position,
    10.0,
    state.progress,
    0.22,
    context.root_axis_a,
    0.16,
    0.17,
    branch_direction(-1.0, 0.12, camera_right, camera_forward),
    camera_right,
    context.branch_bends_a,
  );
  let branch_b = branch_distance(
    local_position,
    branch_a,
    state.progress,
    0.38,
    context.root_axis_b,
    0.135,
    0.15,
    branch_direction(1.0, -0.1, camera_right, camera_forward),
    camera_right,
    context.branch_bends_b,
  );
  let branch_c = branch_distance(
    local_position,
    branch_b,
    state.progress,
    0.57,
    context.root_axis_c,
    0.105,
    0.12,
    branch_direction(-1.0, -0.16, camera_right, camera_forward),
    camera_right,
    context.branch_bends_c,
  );

  return vec2<f32>(main_distance, branch_c);
}

// Sphere tracing draws the bolt analytically so no geometry or static overlay is needed
fn march_lightning(
  origin: vec3<f32>,
  direction: vec3<f32>,
  state: LightningState,
  cloud_context: CloudSampleContext,
) -> EffectResult {
  let show_main = lightning_layer_all() || lightning_layer_main() || lightning_layer_visibility();
  let show_branches =
    lightning_layer_all() || lightning_layer_branches() || lightning_layer_visibility();

  if (
    max(max(state.leader_energy, state.channel_energy), state.branch_energy) < 0.003 ||
    !(show_main || show_branches) ||
    state.progress <= 0.0
  ) {
    return EffectResult(vec3<f32>(0.0), 0.0);
  }

  let offset = cloud_context.offset;
  let top_y = bolt_top_y();
  let bolt_extent = bolt_length();
  let seed = cloud_uniforms.seed;
  let shape_time = bolt_shape_time(state);
  let context = LightningGeometryContext(
    main_bolt_axis(0.22, shape_time, seed),
    main_bolt_axis(0.38, shape_time, seed),
    main_bolt_axis(0.57, shape_time, seed),
    branch_bends(state.progress, shape_time, 0.22, 0.16, 5.37),
    branch_bends(state.progress, shape_time, 0.38, 0.135, 9.11),
    branch_bends(state.progress, shape_time, 0.57, 0.105, 12.73),
  );

  // A level ray never crosses the planes above and below the bolt, so tilt it a hair to keep the division finite
  let slope = select(direction.y, 0.0001, abs(direction.y) < 0.0001);
  let start = (offset.y + top_y - origin.y) / slope;
  let end = (offset.y + top_y - bolt_extent - origin.y) / slope;
  var depth = min(start, end);
  let far_depth = max(start, end);

  if (far_depth <= 0.0) {
    return EffectResult(vec3<f32>(0.0), 0.0);
  }

  depth = max(depth, 0.001);

  var inner_glow = 0.0;
  var outer_glow = 0.0;
  var leader_core = 0.0;
  var stroke_core = 0.0;
  var branch_core = 0.0;
  var effect_coverage = 0.0;
  var diagnostic_core_visibility = 0.0;
  var diagnostic_glow_visibility = 0.0;

  for (var index = 0; index < 96; index += 1) {
    if (depth >= far_depth) {
      break;
    }

    let position = origin + direction * depth;
    let local_position = position - offset;
    let root_depth = top_y - local_position.y;
    let normalized_height = saturate(root_depth / bolt_extent);
    let segment_cell = floor(normalized_height * 22.0);
    let main_segment = step(0.28, hash11(segment_cell + seed * 67.31));
    let local_leader_energy = state.leader_energy * main_segment;
    let local_branch_energy = state.branch_energy;
    let main_energy = local_leader_energy + state.channel_energy;
    let stroke_mix = saturate(state.stroke_energy);
    let distances = bolt_distances(local_position, state, 1.0 + 0.28 * stroke_mix, context);
    let main_active = show_main && main_energy > 0.0005;
    let branch_active = show_branches && local_branch_energy > 0.0005;
    let main_surface = select(10.0, abs(distances.x), main_active);
    let branch_surface = select(10.0, abs(distances.y), branch_active);
    let surface_distance = min(main_surface, branch_surface);
    var root_glow = smoothstep(0.0, 0.075, root_depth);
    var root_core = smoothstep(0.035, 0.12, root_depth);

    // Dense billows hide the core more strongly than the light scattered around it
    let density = density_at_with_context(position, cloud_context);
    let core_visibility = exp(-density * 0.17);
    let glow_visibility = exp(-density * 0.055);
    root_glow *= glow_visibility;
    root_core *= core_visibility;

    let main_inner_coverage =
      select(0.0, saturate(1.0 - main_surface / 0.006), main_active) * root_glow;
    let main_outer_coverage =
      select(0.0, saturate(1.0 - main_surface / 0.013), main_active) * root_glow;
    let branch_inner_coverage =
      select(0.0, saturate(1.0 - branch_surface / 0.005), branch_active) * root_glow;
    let branch_outer_coverage =
      select(0.0, saturate(1.0 - branch_surface / 0.012), branch_active) * root_glow;
    effect_coverage = max(
      effect_coverage,
      max(
        max(0.38 * main_inner_coverage, 0.13 * branch_inner_coverage),
        0.06 * max(main_outer_coverage, branch_outer_coverage),
      ),
    );
    let diagnostic_proximity = max(main_outer_coverage, branch_outer_coverage);
    diagnostic_core_visibility = max(
      diagnostic_core_visibility,
      diagnostic_proximity * core_visibility,
    );
    diagnostic_glow_visibility = max(
      diagnostic_glow_visibility,
      diagnostic_proximity * glow_visibility,
    );

    if (main_active) {
      inner_glow += root_glow * main_energy * min(
        glow_from_distance(main_surface, mix(0.003, 0.0045, stroke_mix), 0.96),
        18.0,
      );
      outer_glow += root_glow * main_energy * min(
        glow_from_distance(main_surface, mix(0.006, 0.011, stroke_mix), 0.72),
        9.0,
      );
    }

    if (branch_active) {
      inner_glow += root_glow * local_branch_energy * min(
        glow_from_distance(branch_surface, 0.0045, 0.96),
        10.0,
      );
      outer_glow += root_glow * local_branch_energy * min(
        glow_from_distance(branch_surface, 0.01, 0.72),
        6.0,
      );
    }

    if (main_active && distances.x < 0.0016) {
      leader_core = root_core * local_leader_energy;
      stroke_core = root_core * state.channel_energy;
      effect_coverage = max(effect_coverage, 0.38 * root_core);
      break;
    }

    if (branch_active && distances.y < 0.0011) {
      branch_core = root_core * local_branch_energy;
      effect_coverage = max(effect_coverage, 0.13 * root_core);
      break;
    }

    depth += max(0.003, surface_distance * 0.48);
  }

  let glow =
    vec3<f32>(0.18, 0.62, 1.5) * min(inner_glow, 20.0) * 0.052 +
    vec3<f32>(0.07, 0.34, 0.94) * min(outer_glow, 16.0) * 0.013;
  let leader = vec3<f32>(0.2, 0.56, 1.18) * leader_core;
  let white_cyan_channel = vec3<f32>(2.5, 2.72, 2.95) * stroke_core;
  let branches = vec3<f32>(1.55, 2.05, 2.65) * branch_core;

  if (lightning_layer_visibility()) {
    let visibility_radiance = vec3<f32>(
      diagnostic_core_visibility,
      diagnostic_glow_visibility,
      max(diagnostic_glow_visibility - diagnostic_core_visibility, 0.0) * 1.8,
    ) * 1.2;
    return EffectResult(visibility_radiance, effect_coverage);
  }

  return EffectResult(glow + leader + white_cyan_channel + branches, effect_coverage);
}
