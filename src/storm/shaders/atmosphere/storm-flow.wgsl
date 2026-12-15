fn curl_noise_2d(position: vec2<f32>) -> vec2<f32> {
  // A rotated finite-difference gradient produces curling motion without a strong source or sink
  let offset = 0.035;
  let derivative_x = (
    atmosphere_noise(position + vec2<f32>(offset, 0.0)) -
    atmosphere_noise(position - vec2<f32>(offset, 0.0))
  ) / (2.0 * offset);
  let derivative_y = (
    atmosphere_noise(position + vec2<f32>(0.0, offset)) -
    atmosphere_noise(position - vec2<f32>(0.0, offset))
  ) / (2.0 * offset);
  let curl = vec2<f32>(derivative_y, -derivative_x);

  return curl / max(1.0, length(curl));
}

fn clear_side_weather_mask(screen: vec2<f32>) -> f32 {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let distortion = (
    atmosphere_noise(
      screen * vec2<f32>(0.31, 0.24) + vec2<f32>(base.seed * 2.7, 4.1)
    ) - 0.5
  ) * 0.16;

  // Preserve a noisy but stable boundary instead of allowing weather to wash over the clear side
  let weather_side = smoothstep(
    storm.rain_and_boundary.w,
    storm.rain_and_boundary.w + 0.46,
    screen.x + distortion,
  );

  return mix(
    1.0 - storm.layer_strengths.y,
    1.0,
    weather_side,
  );
}

fn storm_flow_influence(weather_position: vec2<f32>) -> f32 {
  let storm = atmosphere_uniforms.storm;
  let storm_target = storm.inflow_target_and_extent.xy;
  let extent = max(storm.inflow_target_and_extent.zw, vec2<f32>(0.001));
  let delta = storm_target - weather_position;
  let normalized_distance = length(delta / extent);
  let clear_envelope = smoothstep(
    storm.rain_and_boundary.w,
    storm.rain_and_boundary.w + 0.38,
    weather_position.x,
  );

  // Fade flow both outside the front and near its target to avoid a pinched singularity
  let outer_influence = 1.0 - smoothstep(0.22, 1.45, normalized_distance);
  let target_dead_zone = smoothstep(0.08, 0.3, normalized_distance);

  return outer_influence * target_dead_zone * clear_envelope;
}

fn storm_flow_velocity(weather_position: vec2<f32>) -> vec2<f32> {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let delta = storm.inflow_target_and_extent.xy - weather_position;
  let inward = delta / max(length(delta), 0.001);
  let tangent = vec2<f32>(-inward.y, inward.x);
  let turbulence = curl_noise_2d(
    weather_position * 0.65 + vec2<f32>(base.seed * 5.7, 2.3)
  );

  return inward * storm.flow_controls.x +
    tangent * storm.flow_controls.y +
    turbulence * storm.flow_controls.z;
}

fn backtrace_storm_flow(original_position: vec2<f32>) -> vec2<f32> {
  // Backtracing samples where weather came from and keeps advection stable without storing history
  var position = original_position;
  for (var index = 0; index < 3; index += 1) {
    let influence = storm_flow_influence(position);

    // Without influence this and every later step would leave the position in place
    if (influence == 0.0) {
      break;
    }

    position -= storm_flow_velocity(position) * influence * 0.1;
  }

  return position;
}
