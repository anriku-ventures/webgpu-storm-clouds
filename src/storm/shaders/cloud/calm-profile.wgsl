// Keep this scale synchronized with CPU projection and scissor bounds
fn profile_volume_scale() -> vec3<f32> {
  return vec3<f32>(1.42, 1.4, 1.14);
}

fn profile_transform_sample_position(
  position: vec3<f32>,
  shape_variant: i32,
  shape_shear: f32,
) -> vec3<f32> {
  // Mirrors, shallow rotation, and shear vary silhouettes without changing density connectivity
  var transformed = position;
  if (shape_variant == 1 || shape_variant == 3) {
    transformed.x = -transformed.x;
  }

  if (shape_variant == 2) {
    let direction = select(-1.0, 1.0, shape_shear >= 0.0);
    let angle = direction * (0.045 + abs(shape_shear) * 0.65);
    let sine = sin(angle);
    let cosine = cos(angle);
    let rotated_x = cosine * transformed.x - sine * transformed.y;
    let rotated_y = sine * transformed.x + cosine * transformed.y;
    transformed.x = rotated_x;
    transformed.y = rotated_y;
    transformed.z += transformed.x * shape_shear * 0.3;
  } else if (shape_variant == 3) {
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
  // White crowns stay unclipped while blue-gray recesses reveal internal billow depth
  let underside = vec3<f32>(0.299, 0.368, 0.4715);
  let middle = vec3<f32>(0.621, 0.7015, 0.805);
  let crown = vec3<f32>(0.989, 1.058, 1.15);
  let shadow_fill = vec3<f32>(0.09775, 0.15525, 0.25875);
  let lower_fill = mix(underside, middle, smoothstep(0.08, 0.5, normalized_height));
  let height_fill = mix(lower_fill, crown, smoothstep(0.42, 0.9, normalized_height));
  let visibility = smoothstep(0.03, 0.86, saturate(light_visibility));
  // Dense low-visibility samples retain a cool fill instead of collapsing to featureless black
  let directional_fill = mix(0.18, 1.0, pow(visibility, 1.14));
  let cavity = 1.0 - 0.27 * smoothstep(3.0, 9.0, density);

  return mix(shadow_fill, height_fill, directional_fill) * cavity;
}

fn profile_sun_strength() -> f32 {
  return 1.28;
}

fn profile_sun_color() -> vec3<f32> {
  return vec3<f32>(1.0);
}

fn profile_multiple_scattering_weight() -> f32 {
  return 0.86;
}

fn profile_aerial_tint() -> vec3<f32> {
  return vec3<f32>(0.72, 0.81, 0.91);
}

fn profile_extinction_multiplier(density: f32, normalized_height: f32) -> f32 {
  // Slightly deeper undersides keep genuinely white clouds from reading as flat cutouts
  let underside_depth = mix(1.12, 0.95, smoothstep(0.08, 0.88, normalized_height));

  return underside_depth * mix(1.0, 1.28, smoothstep(2.5, 8.5, density));
}

fn profile_phase(cos_theta: f32) -> f32 {
  // Blend weak backscatter with forward silver lining instead of using one sharp lobe
  return mix(
    henyey_greenstein(-0.18, cos_theta),
    henyey_greenstein(0.37, cos_theta),
    0.72,
  );
}

fn profile_emission_energy() -> f32 {
  return 0.0;
}

fn profile_emission(position: vec3<f32>, context: CloudSampleContext) -> vec3<f32> {
  return vec3<f32>(0.0);
}
