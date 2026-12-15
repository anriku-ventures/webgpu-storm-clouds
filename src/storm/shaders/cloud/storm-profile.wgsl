// Keep this scale synchronized with CPU projection and scissor bounds
fn profile_volume_scale() -> vec3<f32> {
  return vec3<f32>(1.08, 1.28, 1.1);
}

fn profile_transform_sample_position(
  position: vec3<f32>,
  shape_variant: i32,
  shape_shear: f32,
) -> vec3<f32> {
  // Storm companions may mirror or shear the same generated mass without duplicating density memory
  var transformed = position;

  if (shape_variant == 1 || shape_variant == 3) {
    transformed.x = -transformed.x;
  }

  if (shape_variant == 2) {
    transformed.z = -transformed.z;
  }

  if (shape_variant == 3) {
    transformed.x += transformed.y * shape_shear;
    transformed.z += transformed.x * shape_shear * 0.35;
  } else {
    transformed.x += transformed.y * shape_shear * 0.5;
  }

  return transformed;
}

fn profile_ambient(
  position: vec3<f32>,
  normalized_height: f32,
  density: f32,
  light_visibility: f32,
) -> vec3<f32> {
  // Restrained blue fill preserves lobe separation while keeping the core convincingly heavy
  let deep_core = vec3<f32>(0.002, 0.006, 0.015);
  let blue_fill = vec3<f32>(0.018, 0.035, 0.058);
  let silver_fill = vec3<f32>(0.052, 0.073, 0.095);
  let height_fill = mix(
    mix(deep_core, blue_fill, smoothstep(0.12, 0.55, normalized_height)),
    silver_fill,
    smoothstep(0.58, 0.96, normalized_height),
  );

  return height_fill * (1.0 - 0.25 * smoothstep(7.0, 18.0, density));
}

fn profile_sun_strength() -> f32 {
  return 0.28;
}

fn profile_sun_color() -> vec3<f32> {
  return vec3<f32>(0.68, 0.79, 0.9);
}

fn profile_multiple_scattering_weight() -> f32 {
  return 1.0;
}

fn profile_aerial_tint() -> vec3<f32> {
  return vec3<f32>(0.08, 0.14, 0.22);
}

fn profile_extinction_multiplier(density: f32, normalized_height: f32) -> f32 {
  // Dense cores extinguish aggressively while upper tiers retain enough light to show structure
  let dense_core = mix(0.96, 1.42, smoothstep(2.0, 14.0, density));

  return dense_core * mix(1.08, 0.94, normalized_height);
}

fn profile_phase(cos_theta: f32) -> f32 {
  return mix(
    henyey_greenstein(-0.18, cos_theta),
    henyey_greenstein(0.38, cos_theta),
    0.72,
  );
}

// Emission is marched for a flash of unit strength, and the resolve pass scales it by the live flash
fn profile_emission_energy() -> f32 {
  // Emission lights cloud density internally while analytical geometry remains a separate effect
  return select(0.0, 1.0, lightning_layer_all() || lightning_layer_emission());
}

fn profile_emission(position: vec3<f32>, context: CloudSampleContext) -> vec3<f32> {
  return lightning_emission_at(position - context.offset, context.emission);
}

fn profile_effect(
  origin: vec3<f32>,
  direction: vec3<f32>,
  context: CloudSampleContext,
) -> EffectResult {
  // Emission isolation intentionally suppresses the visible bolt for transport debugging
  if (lightning_layer_emission()) {
    return EffectResult(vec3<f32>(0.0), 0.0);
  }

  let state = lightning_state(
    cloud_uniforms.time,
    cloud_uniforms.lightning_mode,
    cloud_uniforms.lightning_seed,
  );

  return march_lightning(origin, direction, state, context);
}
