struct StormFields {
  broad: f32,
  detail: f32,
  combined: f32,
  front_mask: f32,
  local_mask: f32,
};

fn broad_feeder_band(value: f32, center: f32, half_width: f32, feather: f32) -> f32 {
  let lower = smoothstep(center - half_width - feather, center - half_width + feather, value);
  let upper = 1.0 - smoothstep(
    center + half_width - feather,
    center + half_width + feather,
    value,
  );

  return lower * upper;
}

fn feeder_band_layer(
  screen: vec2<f32>,
  flow_screen: vec2<f32>,
  flow_weather_space: vec2<f32>,
  weather_warp: vec2<f32>,
) -> AtmosphereLayerSample {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let local_delta = flow_screen - storm.inflow_target_and_extent.xy;
  let relative = local_delta / max(storm.inflow_target_and_extent.zw, vec2<f32>(0.001));
  let normalized_distance = length(relative);
  let band_envelope = 1.0 - smoothstep(0.18, 1.45, normalized_distance);

  if (band_envelope == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let vertical = smoothstep(-0.68, -0.34, screen.y) *
    (1.0 - smoothstep(0.72, 1.02, screen.y));
  let incoming_side = 1.0 - smoothstep(
    storm.inflow_target_and_extent.x - 0.04,
    storm.inflow_target_and_extent.x + 0.28,
    screen.x,
  );

  // Both masks multiply every sheet, so a zero skips the flow-aligned fields
  if (vertical == 0.0 || incoming_side == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let velocity = storm_flow_velocity(screen);
  let flow_direction = velocity / max(length(velocity), 0.001);
  let cross_direction = vec2<f32>(-flow_direction.y, flow_direction.x);
  let along_flow = dot(local_delta, flow_direction);
  let across_flow = dot(local_delta, cross_direction);
  let coordinates_a = vec2<f32>(
    along_flow * 0.58 + across_flow * 0.12,
    across_flow * 3.15 - along_flow * 0.16,
  ) + weather_warp * vec2<f32>(0.82, 0.5) + vec2<f32>(1.7, 4.9);
  let medium = atmosphere_fbm(coordinates_a * 2.35 + vec2<f32>(3.7, -6.1));
  let approach = 1.0 - smoothstep(0.18, 1.22, normalized_distance);
  let convergence = mix(1.0, 0.08, approach);
  let band_coordinate =
    local_delta.y +
    local_delta.x * 0.06 +
    (medium - 0.5) * 0.13 +
    weather_warp.y * 0.08;
  let band_a = broad_feeder_band(band_coordinate, 0.44 * convergence, 0.065, 0.04);
  let band_b = broad_feeder_band(band_coordinate, -0.22 * convergence, 0.075, 0.045);
  let broad_bands = max(band_a * 0.78, band_b * 0.62);

  // Sheets only exist inside the two broad bands
  if (broad_bands == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let coordinates_b = vec2<f32>(
    along_flow * 0.47 - across_flow * 0.1,
    across_flow * 3.7 + along_flow * 0.19,
  ) + weather_warp.yx * vec2<f32>(0.58, 0.72) + vec2<f32>(-4.3, 2.1);
  let coordinates_c = vec2<f32>(
    along_flow * 0.66 + across_flow * 0.08,
    across_flow * 2.62 - along_flow * 0.23,
  ) + weather_warp * vec2<f32>(0.48, 0.65) + vec2<f32>(6.8, -3.7);
  let sheet_a = smoothstep(0.42, 0.62, atmosphere_fbm(coordinates_a));
  let sheet_b = smoothstep(0.45, 0.64, atmosphere_fbm(coordinates_b));
  let sheet_c = smoothstep(0.47, 0.66, atmosphere_fbm(coordinates_c));
  let ridged = 1.0 - abs(medium * 2.0 - 1.0);
  let breakup = smoothstep(
    0.18,
    0.55,
    atmosphere_fbm(
      flow_weather_space * vec2<f32>(1.14, 1.72) +
      weather_warp * 0.8 +
      vec2<f32>(base.seed * 8.1, -2.6)
    ),
  );
  let cloud_texture = mix(
    0.42,
    1.0,
    saturate(sheet_a * 0.62 + sheet_b * 0.5 + sheet_c * 0.38),
  );
  let sheets = broad_bands * cloud_texture *
    mix(0.5, 1.0, smoothstep(0.32, 0.78, ridged)) *
    smoothstep(0.12, 0.68, breakup);
  // Feeder sheets may cross the protected clear side while opaque storm masses may not
  let clear_mask = mix(0.14, 1.0, clear_side_weather_mask(screen));
  let alpha = sheets * vertical * band_envelope * clear_mask * incoming_side *
    storm.layer_strengths.x * mix(0.28, 0.82, approach);
  let color = mix(
    vec3<f32>(0.75, 0.8, 0.84),
    vec3<f32>(0.12, 0.24, 0.38),
    smoothstep(0.18, 0.92, approach),
  );

  return AtmosphereLayerSample(color, alpha);
}

// Directional composition uses normalized screen space while texture fields stay aspect-correct
fn storm_front_mask(screen: vec2<f32>, field: f32) -> f32 {
  let storm = atmosphere_uniforms.storm;
  let transition = storm.transition_and_extent.xy;
  let extent = storm.transition_and_extent.zw;
  let softness = storm.weather_controls.x;
  let distortion = (field - 0.5) * 0.3;
  let directional_coordinate = screen.x + screen.y * 0.18 + distortion;
  let edge_front = smoothstep(
    transition.x - softness * 1.7,
    transition.x + softness * 1.4,
    directional_coordinate,
  );
  let vertical_reach = 1.0 - smoothstep(extent.y * 0.72, extent.y, abs(screen.y - transition.y));
  let local_center = storm.inflow_target_and_extent.xy;
  let local_distance = length(
    (screen - local_center) / max(storm.inflow_target_and_extent.zw, vec2<f32>(0.001)),
  );
  let local_front = 1.0 - smoothstep(0.34, 1.24, local_distance + distortion * 0.34);

  return saturate(
    max(edge_front * mix(0.72, 1.0, vertical_reach), local_front * 0.52) *
    storm.weather_controls.w *
    clear_side_weather_mask(screen)
  );
}

fn build_storm_fields(
  screen: vec2<f32>,
  weather_space: vec2<f32>,
  weather_warp: vec2<f32>,
) -> StormFields {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let coordinates = vec2<f32>(
    weather_space.x * 0.55 + weather_space.y * 0.32,
    weather_space.y * 1.1 - weather_space.x * 0.18,
  ) + weather_warp * vec2<f32>(0.78, 0.5) +
    vec2<f32>(-base.time * 0.003, base.seed * 4.3 + 1.7);
  let broad = atmosphere_fbm(coordinates);
  let detail = atmosphere_fbm(coordinates * 2.9 + vec2<f32>(6.4, -2.9));
  let combined = broad * 0.68 + detail * 0.32;
  let front_mask = storm_front_mask(screen, combined);
  let local_center = storm.inflow_target_and_extent.xy;
  let local_distance = length(
    (screen - local_center) / max(storm.inflow_target_and_extent.zw, vec2<f32>(0.001))
  );
  let local_mask = (1.0 - smoothstep(0.34, 1.2, local_distance)) *
    mix(0.42, 1.0, smoothstep(0.35, 0.68, combined)) * front_mask;

  return StormFields(broad, detail, combined, front_mask, local_mask);
}

fn broad_storm_veil_layer(fields: StormFields) -> AtmosphereLayerSample {
  let cloud_field = smoothstep(0.34, 0.68, fields.combined);
  let local_weight = mix(0.38, 1.12, fields.local_mask);
  let alpha = fields.front_mask * local_weight * mix(0.1, 0.24, cloud_field) *
    mix(0.78, 1.0, fields.detail);
  let color = mix(
    vec3<f32>(0.045, 0.085, 0.14),
    vec3<f32>(0.18, 0.27, 0.36),
    fields.broad * 0.68,
  );

  return AtmosphereLayerSample(color, alpha);
}

fn local_storm_mass_layer(
  screen: vec2<f32>,
  fields: StormFields,
) -> AtmosphereLayerSample {
  let underside = 1.0 - smoothstep(-0.54, 0.44, screen.y);
  let mass_height = smoothstep(-0.58, -0.02, screen.y);
  let cloud_field = smoothstep(0.34, 0.62, fields.combined * 0.68 + fields.detail * 0.32);
  let mass = fields.front_mask * cloud_field *
    mix(0.16, 1.0, fields.local_mask) * mix(0.62, 1.0, underside) * mass_height;
  // Extra humidity stays beneath the local storm instead of broadening the front across the sky
  let humid_understorm = fields.local_mask * (1.0 - smoothstep(-0.1, 0.55, screen.y));
  let alpha = mass * mix(0.14, 0.32, fields.detail) * mix(1.0, 1.16, humid_understorm);
  let silver = smoothstep(0.42, 0.58, fields.combined) *
    (1.0 - smoothstep(0.62, 0.78, fields.combined)) *
    smoothstep(-0.42, 0.28, screen.y);
  let mass_color = mix(
    vec3<f32>(0.055, 0.095, 0.16),
    vec3<f32>(0.2, 0.29, 0.39),
    silver * 0.38,
  );
  let color = mix(mass_color, vec3<f32>(0.13, 0.22, 0.33), humid_understorm * 0.18);

  return AtmosphereLayerSample(color, alpha);
}

fn lightning_flash_layer(
  fields: StormFields,
  state: LightningState,
) -> AtmosphereLayerSample {
  let response = atmosphere_uniforms.storm.rain_and_boundary.z;
  let flash = state.atmosphere_flash * response;
  let alpha = flash * fields.front_mask * mix(0.12, 0.34, fields.detail);

  return AtmosphereLayerSample(vec3<f32>(0.48, 0.64, 0.82), alpha);
}
