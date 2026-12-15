struct CalmLobeVariation {
  center: vec3<f32>,
  radii: vec3<f32>,
};

// Each hundred-index family uses at most 32 authored lobes
const LOBES_PER_FAMILY = 32u;
const LOBE_SLOTS = 6u * LOBES_PER_FAMILY;
var<workgroup> lobe_variations: array<CalmLobeVariation, LOBE_SLOTS>;

fn generation_hash(seed: u32, index: u32, salt: u32) -> f32 {
  // The golden-ratio multiplier prevents neighboring lobe indices from sharing bit patterns
  let mixed = seed ^ (index * 0x9e3779b9u) ^ salt;

  return f32(hash_u32(mixed)) * (1.0 / 4294967295.0);
}

// Fixed domain separators derive independent x, y, and z variation from one lobe index
fn generation_hash3(seed: u32, index: u32, salt: u32) -> vec3<f32> {
  return vec3<f32>(
    generation_hash(seed, index, salt + 0x68bc21ebu),
    generation_hash(seed, index, salt + 0x02e5be93u),
    generation_hash(seed, index, salt + 0x967a889bu),
  );
}

fn prepare_lobe_variations(lane: u32) {
  let seed = generation_seed();
  for (var slot = lane; slot < LOBE_SLOTS; slot += 64u) {
    let index = (slot / LOBES_PER_FAMILY) * 100u + slot % LOBES_PER_FAMILY;
    lobe_variations[slot] = CalmLobeVariation(
      generation_hash3(seed, index, 0x3c6ef372u) * 2.0 - 1.0,
      generation_hash3(seed, index, 0xbb67ae85u) * 2.0 - 1.0,
    );
  }
}

fn calm_varied_lobe(
  position: vec3<f32>,
  center: vec3<f32>,
  radii: vec3<f32>,
  index: u32,
  center_fraction: vec3<f32>,
  radius_fraction: vec3<f32>,
  variation: f32,
) -> f32 {
  let slot = (index / 100u) * LOBES_PER_FAMILY + index % 100u;
  let random = lobe_variations[slot];
  let center_jitter = radii * center_fraction * variation;
  let radius_jitter = radius_fraction * variation;
  let varied_center = center + random.center * center_jitter;
  let varied_radii = radii * max(
    vec3<f32>(0.72),
    vec3<f32>(1.0) + random.radii * radius_jitter,
  );

  return ellipsoid(position, varied_center, varied_radii);
}

fn calm_front_lobe(
  position: vec3<f32>,
  center: vec3<f32>,
  radii: vec3<f32>,
  index: u32,
  variation: f32,
) -> f32 {
  return calm_varied_lobe(
    position,
    center,
    radii,
    index,
    vec3<f32>(0.16, 0.18, 0.12),
    vec3<f32>(0.14),
    variation,
  );
}

fn calm_storm_like_lobe(
  position: vec3<f32>,
  center: vec3<f32>,
  radii: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index: u32,
  variation: f32,
) -> f32 {
  return calm_front_lobe(
    position,
    center * family_scale + family_offset,
    radii * family_scale,
    index,
    variation,
  );
}

fn calm_core_lobe(
  position: vec3<f32>,
  center: vec3<f32>,
  radii: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index: u32,
  variation: f32,
) -> f32 {
  return calm_varied_lobe(
    position,
    center * family_scale + family_offset,
    radii * family_scale,
    index,
    vec3<f32>(0.055, 0.065, 0.045),
    vec3<f32>(0.08),
    variation,
  );
}

fn calm_connected_core(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  // Broad, deeply overlapping lobes guarantee one cloud before random surface detail is applied
  var field = calm_core_lobe(
    position,
    vec3<f32>(0.0, -0.25, 0.04),
    vec3<f32>(0.95, 0.42, 0.7),
    family_scale,
    family_offset,
    index_offset,
    variation,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(-0.5, -0.02, 0.02), vec3<f32>(0.64, 0.49, 0.61), family_scale, family_offset, index_offset + 1u, variation),
    0.18,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(0.0, 0.15, -0.01), vec3<f32>(0.7, 0.6, 0.65), family_scale, family_offset, index_offset + 2u, variation),
    0.2,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(0.5, 0.06, 0.03), vec3<f32>(0.63, 0.5, 0.6), family_scale, family_offset, index_offset + 3u, variation),
    0.18,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(-0.23, 0.5, 0.0), vec3<f32>(0.49, 0.43, 0.51), family_scale, family_offset, index_offset + 4u, variation),
    0.16,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(0.35, 0.48, 0.02), vec3<f32>(0.49, 0.42, 0.5), family_scale, family_offset, index_offset + 5u, variation),
    0.16,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(-0.9, -0.1, 0.03), vec3<f32>(0.53, 0.37, 0.55), family_scale, family_offset, index_offset + 6u, variation),
    0.16,
  );
  field = smooth_max(
    field,
    calm_core_lobe(position, vec3<f32>(0.88, -0.08, 0.03), vec3<f32>(0.52, 0.38, 0.54), family_scale, family_offset, index_offset + 7u, variation),
    0.16,
  );

  return field;
}

fn calm_storm_like_macro(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  // Macro lobes overlap the core deeply, but stay small enough that no one lobe can become a smooth horn or teardrop when the bank is rotated
  var field = calm_storm_like_lobe(position, vec3<f32>(0.0, -0.3, 0.05), vec3<f32>(0.72, 0.36, 0.57), family_scale, family_offset, index_offset, variation * 0.58);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.54, -0.11, 0.03), vec3<f32>(0.48, 0.42, 0.49), family_scale, family_offset, index_offset + 1u, variation * 0.58), 0.14);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.12, 0.06, -0.03), vec3<f32>(0.53, 0.5, 0.52), family_scale, family_offset, index_offset + 2u, variation * 0.58), 0.15);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.34, 0.14, 0.04), vec3<f32>(0.49, 0.48, 0.5), family_scale, family_offset, index_offset + 3u, variation * 0.58), 0.15);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.69, 0.01, 0.02), vec3<f32>(0.36, 0.36, 0.4), family_scale, family_offset, index_offset + 4u, variation * 0.58), 0.12);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.28, 0.44, 0.02), vec3<f32>(0.4, 0.42, 0.42), family_scale, family_offset, index_offset + 5u, variation * 0.58), 0.13);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.17, 0.57, 0.03), vec3<f32>(0.4, 0.36, 0.4), family_scale, family_offset, index_offset + 6u, variation * 0.58), 0.12);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.55, 0.45, 0.0), vec3<f32>(0.34, 0.32, 0.36), family_scale, family_offset, index_offset + 7u, variation * 0.58), 0.11);

  return field;
}

fn calm_wide_macro_extensions(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  // Thick overlapping shoulders extend the bank without introducing long shelf-like horns
  var field = calm_storm_like_lobe(position, vec3<f32>(-0.9, -0.22, 0.05), vec3<f32>(0.43, 0.31, 0.45), family_scale, family_offset, index_offset, variation * 0.58);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.9, -0.22, 0.05), vec3<f32>(0.43, 0.31, 0.45), family_scale, family_offset, index_offset + 1u, variation * 0.58), 0.13);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.78, 0.09, 0.02), vec3<f32>(0.43, 0.39, 0.44), family_scale, family_offset, index_offset + 2u, variation * 0.58), 0.13);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.78, 0.09, 0.02), vec3<f32>(0.43, 0.39, 0.44), family_scale, family_offset, index_offset + 3u, variation * 0.58), 0.13);

  // Front supports remain inside the structural halo and add depth rather than separate blobs
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.67, -0.22, -0.38), vec3<f32>(0.42, 0.3, 0.4), family_scale, family_offset, index_offset + 4u, variation * 0.58), 0.11);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.67, -0.22, -0.38), vec3<f32>(0.42, 0.3, 0.4), family_scale, family_offset, index_offset + 5u, variation * 0.58), 0.11);

  return field;
}

fn calm_medium_billow_shell(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  let shell_scale = family_scale * vec3<f32>(0.94, 0.96, 0.96);
  var field = calm_storm_like_lobe(position, vec3<f32>(-0.72, -0.22, -0.38), vec3<f32>(0.39, 0.33, 0.31), shell_scale, family_offset, index_offset, variation * 0.82);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.5, 0.1, -0.46), vec3<f32>(0.4, 0.41, 0.32), shell_scale, family_offset, index_offset + 1u, variation * 0.82), 0.055);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.24, 0.4, -0.34), vec3<f32>(0.38, 0.42, 0.34), shell_scale, family_offset, index_offset + 2u, variation * 0.82), 0.055);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.05, 0.58, -0.43), vec3<f32>(0.36, 0.35, 0.31), shell_scale, family_offset, index_offset + 3u, variation * 0.82), 0.05);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.34, 0.43, -0.34), vec3<f32>(0.38, 0.4, 0.34), shell_scale, family_offset, index_offset + 4u, variation * 0.82), 0.055);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.58, 0.22, -0.45), vec3<f32>(0.38, 0.38, 0.31), shell_scale, family_offset, index_offset + 5u, variation * 0.82), 0.055);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.77, -0.06, -0.36), vec3<f32>(0.35, 0.33, 0.3), shell_scale, family_offset, index_offset + 6u, variation * 0.82), 0.05);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.55, -0.34, -0.45), vec3<f32>(0.42, 0.27, 0.31), shell_scale, family_offset, index_offset + 7u, variation * 0.82), 0.05);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.18, -0.31, -0.35), vec3<f32>(0.42, 0.28, 0.33), shell_scale, family_offset, index_offset + 8u, variation * 0.82), 0.05);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.22, -0.3, -0.46), vec3<f32>(0.41, 0.27, 0.3), shell_scale, family_offset, index_offset + 9u, variation * 0.82), 0.05);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.57, -0.28, -0.35), vec3<f32>(0.39, 0.27, 0.32), shell_scale, family_offset, index_offset + 10u, variation * 0.82), 0.05);

  // Shoulder cells keep wide banks billowed without extending beyond the macro envelope
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.92, -0.18, -0.4), vec3<f32>(0.29, 0.26, 0.27), shell_scale, family_offset, index_offset + 11u, variation * 0.82), 0.04);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-1.03, 0.08, -0.42), vec3<f32>(0.28, 0.29, 0.26), shell_scale, family_offset, index_offset + 12u, variation * 0.82), 0.04);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.91, 0.32, -0.4), vec3<f32>(0.27, 0.29, 0.27), shell_scale, family_offset, index_offset + 13u, variation * 0.82), 0.04);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.92, -0.17, -0.4), vec3<f32>(0.29, 0.26, 0.27), shell_scale, family_offset, index_offset + 14u, variation * 0.82), 0.04);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(1.02, 0.09, -0.42), vec3<f32>(0.28, 0.29, 0.26), shell_scale, family_offset, index_offset + 15u, variation * 0.82), 0.04);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.9, 0.33, -0.4), vec3<f32>(0.27, 0.29, 0.27), shell_scale, family_offset, index_offset + 16u, variation * 0.82), 0.04);

  return field;
}

fn calm_storm_like_front(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  let support_scale = family_scale * vec3<f32>(0.82, 0.88, 0.9);
  var field = calm_storm_like_lobe(position, vec3<f32>(-0.75, -0.23, -0.53), vec3<f32>(0.35, 0.29, 0.26), support_scale, family_offset, index_offset, variation);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.54, 0.1, -0.68), vec3<f32>(0.38, 0.4, 0.27), support_scale, family_offset, index_offset + 1u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.27, 0.44, -0.5), vec3<f32>(0.36, 0.41, 0.29), support_scale, family_offset, index_offset + 2u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.04, 0.64, -0.63), vec3<f32>(0.33, 0.32, 0.25), support_scale, family_offset, index_offset + 3u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.33, 0.48, -0.48), vec3<f32>(0.36, 0.39, 0.29), support_scale, family_offset, index_offset + 4u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.58, 0.27, -0.66), vec3<f32>(0.35, 0.36, 0.26), support_scale, family_offset, index_offset + 5u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.8, -0.07, -0.52), vec3<f32>(0.31, 0.3, 0.25), support_scale, family_offset, index_offset + 6u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.59, -0.35, -0.66), vec3<f32>(0.41, 0.23, 0.25), support_scale, family_offset, index_offset + 7u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.2, -0.31, -0.5), vec3<f32>(0.4, 0.25, 0.28), support_scale, family_offset, index_offset + 8u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.2, -0.32, -0.7), vec3<f32>(0.39, 0.24, 0.24), support_scale, family_offset, index_offset + 9u, variation), 0.035);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.58, -0.29, -0.51), vec3<f32>(0.36, 0.24, 0.27), support_scale, family_offset, index_offset + 10u, variation), 0.035);

  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.55, 0.32, -0.91), vec3<f32>(0.26, 0.28, 0.19), family_scale, family_offset, index_offset + 11u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.2, 0.55, -0.94), vec3<f32>(0.25, 0.26, 0.19), family_scale, family_offset, index_offset + 12u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.18, 0.58, -0.91), vec3<f32>(0.25, 0.26, 0.19), family_scale, family_offset, index_offset + 13u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.48, 0.38, -0.93), vec3<f32>(0.24, 0.26, 0.19), family_scale, family_offset, index_offset + 14u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.68, 0.08, -0.9), vec3<f32>(0.22, 0.24, 0.18), family_scale, family_offset, index_offset + 15u, variation), 0.022);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.38, -0.08, -0.95), vec3<f32>(0.27, 0.22, 0.19), family_scale, family_offset, index_offset + 16u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.18, -0.05, -0.94), vec3<f32>(0.27, 0.22, 0.19), family_scale, family_offset, index_offset + 17u, variation), 0.024);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.67, 0.08, -1.0), vec3<f32>(0.2, 0.22, 0.16), family_scale, family_offset, index_offset + 18u, variation), 0.016);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.38, 0.42, -1.02), vec3<f32>(0.21, 0.22, 0.16), family_scale, family_offset, index_offset + 19u, variation), 0.016);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.02, 0.63, -1.0), vec3<f32>(0.21, 0.21, 0.16), family_scale, family_offset, index_offset + 20u, variation), 0.016);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.34, 0.54, -1.03), vec3<f32>(0.21, 0.22, 0.16), family_scale, family_offset, index_offset + 21u, variation), 0.016);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.61, 0.28, -1.0), vec3<f32>(0.2, 0.21, 0.16), family_scale, family_offset, index_offset + 22u, variation), 0.016);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.7, -0.11, -0.98), vec3<f32>(0.18, 0.2, 0.15), family_scale, family_offset, index_offset + 23u, variation), 0.015);

  return field;
}

fn calm_wide_front_extensions(
  position: vec3<f32>,
  family_scale: vec3<f32>,
  family_offset: vec3<f32>,
  index_offset: u32,
  variation: f32,
) -> f32 {
  let support_scale = family_scale * vec3<f32>(0.84, 0.9, 0.92);
  var field = calm_storm_like_lobe(position, vec3<f32>(-0.86, -0.2, -0.62), vec3<f32>(0.33, 0.28, 0.25), support_scale, family_offset, index_offset, variation);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-1.04, 0.06, -0.72), vec3<f32>(0.31, 0.33, 0.23), support_scale, family_offset, index_offset + 1u, variation), 0.032);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.98, 0.36, -0.68), vec3<f32>(0.3, 0.32, 0.24), support_scale, family_offset, index_offset + 2u, variation), 0.032);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(-0.78, 0.55, -0.73), vec3<f32>(0.28, 0.28, 0.22), support_scale, family_offset, index_offset + 3u, variation), 0.03);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.85, -0.19, -0.64), vec3<f32>(0.32, 0.28, 0.24), support_scale, family_offset, index_offset + 4u, variation), 0.032);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(1.03, 0.07, -0.73), vec3<f32>(0.3, 0.33, 0.22), support_scale, family_offset, index_offset + 5u, variation), 0.032);
  field = smooth_max(field, calm_storm_like_lobe(position, vec3<f32>(0.97, 0.37, -0.69), vec3<f32>(0.29, 0.31, 0.22), support_scale, family_offset, index_offset + 6u, variation), 0.03);

  return field;
}

fn profile_build_base(
  position: vec3<f32>,
  seed_offset: vec3<f32>,
) -> vec4<f32> {
  // Counter the wider volume so existing lobes keep their physical size
  var point = vec3<f32>(position.x * 1.3786408, position.y, position.z);

  // Independent salts keep warp axes and frequency bands decorrelated within one cloud seed
  let procedural_warp = vec3<f32>(
    value_noise(point * 1.32 + seed_offset + vec3<f32>(2.1, 7.3, 1.7), 0x19f913afu),
    value_noise(point * 1.28 + seed_offset + vec3<f32>(8.7, 2.4, 5.9), 0xb5297a4du),
    value_noise(point * 1.36 + seed_offset + vec3<f32>(4.3, 9.1, 3.2), 0x68e31da4u),
  ) - 0.5;
  point += procedural_warp * vec3<f32>(0.24, 0.18, 0.22);

  let value_perlin = fbm(point * 1.96 + seed_offset, 0x1b56c4e9u, 5);
  let gradient_perlin = gradient_fbm(point * 1.8 + seed_offset, 0x1b56c4e9u, 5);
  let perlin = mix(value_perlin, gradient_perlin, 0.34);
  let low_cell_a = 1.0 - low_frequency_worley(point * 2.45 + seed_offset.zxy, 0x94d049bbu);
  let low_cell_b = 1.0 - low_frequency_worley(point * 4.9 + seed_offset.yxz, 0xed5ad4bbu);
  let low_cell_c = 1.0 - low_frequency_worley(point * 9.8 + seed_offset.xzy + vec3<f32>(3.1, 7.7, 5.3), 0x369dea0fu);
  let low_frequency_fbm = low_cell_a * 0.625 + low_cell_b * 0.25 + low_cell_c * 0.125;
  let perlin_worley = remap01(perlin, -(1.0 - low_frequency_fbm), 1.0);

  let shape_variation = 0.72;
  let shape_position = point * vec3<f32>(1.17, 1.025, 1.16);
  let mirrored_billow_position = vec3<f32>(
    shape_position.x + sign(shape_position.z) * shape_position.y * 0.035,
    shape_position.y,
    -abs(shape_position.z),
  );
  let core_field = calm_connected_core(
    shape_position,
    vec3<f32>(1.0),
    vec3<f32>(-0.04, -0.04, 0.0),
    400u,
    shape_variation * 0.72,
  );
  let solid_core = smoothstep(0.2, 0.38, core_field);
  var macro_field = calm_storm_like_macro(
    shape_position,
    vec3<f32>(1.0),
    vec3<f32>(-0.04, -0.04, 0.0),
    0u,
    shape_variation,
  );
  macro_field = smooth_max(
    macro_field,
    calm_wide_macro_extensions(
      shape_position,
      vec3<f32>(1.0),
      vec3<f32>(-0.04, -0.04, 0.0),
      200u,
      shape_variation,
    ),
    0.14,
  );

  // Randomness sculpts a stable hierarchy instead of deciding whether the bank stays connected
  let core_support = smoothstep(-0.34, -0.01, core_field);
  let core_noise = (perlin - 0.5) * 0.34 + (low_cell_a - 0.5) * 0.12;
  let dense_core = smoothstep(0.04, 0.28, core_field + core_noise);
  let structural_field = smooth_max(core_field, macro_field, 0.16);
  macro_field += (perlin - 0.5) * 1.18;
  macro_field += (low_cell_a - 0.5) * 0.38;
  macro_field += (low_cell_b - 0.5) * 0.3;
  macro_field += (low_cell_c - 0.5) * 0.07;
  let medium_coverage = smoothstep(-0.045, 0.17, macro_field) * core_support;
  let detail_support = smoothstep(-0.24, -0.005, structural_field);
  var final_coverage = solid_core;

  // The shell can only add coverage between the solid core and the outer support
  if (solid_core < 1.0 && (core_field > -0.34 || detail_support > 0.0)) {
    var medium_shell_field = calm_medium_billow_shell(
      mirrored_billow_position,
      vec3<f32>(1.0),
      vec3<f32>(-0.04, -0.04, 0.0),
      500u,
      shape_variation,
    );
    medium_shell_field += (perlin - 0.5) * 0.32;
    medium_shell_field += (low_cell_b - 0.5) * 0.16;
    let medium_shell_coverage = smoothstep(-0.02, 0.18, medium_shell_field);
    let core_breakup = mix(0.72, 1.0, smoothstep(0.18, 0.7, perlin_worley));
    let recessed_core = dense_core * smoothstep(-0.52, 0.03, shape_position.z) *
      core_breakup * mix(0.4, 1.0, medium_shell_coverage);
    let medium_billows = medium_coverage * mix(0.08, 0.9, medium_shell_coverage);
    final_coverage = max(solid_core, max(recessed_core * 0.82, medium_billows));

    // Both masks multiply the front billows, so a zero in either skips the entire lobe family
    if (medium_shell_coverage > 0.0 && detail_support > 0.0) {
      var billow_field = calm_storm_like_front(
        shape_position,
        vec3<f32>(1.0),
        vec3<f32>(-0.04, -0.04, 0.0),
        100u,
        shape_variation,
      );
      billow_field = smooth_max(
        billow_field,
        calm_wide_front_extensions(
          shape_position,
          vec3<f32>(1.0),
          vec3<f32>(-0.04, -0.04, 0.0),
          300u,
          shape_variation,
        ),
        0.035,
      );

      billow_field += (perlin - 0.5) * 0.42;
      billow_field += (low_cell_b - 0.5) * 0.22;
      let billow_coverage = smoothstep(-0.12, 0.08, billow_field);
      let edge_detail = billow_coverage * medium_shell_coverage * detail_support *
        smoothstep(-0.24, 0.04, macro_field) * 0.86;
      final_coverage = max(final_coverage, edge_detail);
    }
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
  let covered_cloud = remap01(
    base_cloud,
    1.0 - coverage * 0.62,
    1.0,
  ) * coverage;

  let height = (f32(coordinate.y) + 0.5) / f32(dimensions.y);
  let high_frequency_modifier = mix(high_frequency_fbm, 1.0 - high_frequency_fbm, saturate(height * 9.0));
  let surface_weight = 1.0 - smoothstep(0.52, 0.92, covered_cloud);
  let underside_weight = mix(1.18, 0.88, smoothstep(0.08, 0.58, height));
  let medium_erosion = pow(1.0 - low_frequency_fbm, 1.18) * surface_weight * 0.095;
  let connected_core_floor = smoothstep(0.92, 0.985, coverage) * 0.3;
  let detailed_cloud = max(
    covered_cloud - medium_erosion - high_frequency_modifier * surface_weight *
      0.4 * underside_weight,
    connected_core_floor,
  );

  var density = smoothstep(0.03, 0.22, detailed_cloud);
  density *= mix(0.54, 1.0, covered_cloud);
  density = max(density, smoothstep(0.64, 0.9, covered_cloud) * 0.1);

  let bottom_fade = smoothstep(0.035, 0.12, height);
  let top_fade = 1.0 - smoothstep(0.95, 0.995, height);
  let shaped_density = saturate(density * bottom_fade * top_fade);

  // The full unorm range keeps thin cloud edges free of visible density steps
  return smoothstep(0.03, 0.22, shaped_density);
}
