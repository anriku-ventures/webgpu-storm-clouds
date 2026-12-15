fn distant_cloud_layer(
  screen: vec2<f32>,
  weather_space: vec2<f32>,
  weather_warp: vec2<f32>,
) -> AtmosphereLayerSample {
  let base = atmosphere_uniforms.base;
  let vertical = smoothstep(-0.82, -0.55, screen.y) *
    (1.0 - smoothstep(-0.19, 0.1, screen.y));

  // The band mask multiplies every fragment, so a zero skips both fields
  if (vertical == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let coordinates = vec2<f32>(
    weather_space.x * 0.58 + weather_space.y * 0.27,
    weather_space.y * 3.25 - weather_space.x * 0.08,
  ) + weather_warp * vec2<f32>(0.76, 0.42) +
    vec2<f32>(base.time * base.distant_cloud_speed, base.seed * 9.7);
  let breakup = atmosphere_fbm(coordinates * 2.85 + vec2<f32>(5.1, -3.2));
  let breakup_coverage = smoothstep(0.5, 0.76, breakup);

  // Fragments only exist where the breakup field leaves coverage
  if (breakup_coverage == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let broad = atmosphere_fbm(coordinates);
  let fragments = smoothstep(0.6, 0.74, broad * 0.7 + breakup * 0.3) * breakup_coverage;
  let alpha = fragments * vertical * base.distant_cloud_strength * 0.66;
  let view_direction = atmosphere_view_direction(screen);
  let sun_alignment = pow(
    saturate(dot(view_direction, base.sun_direction) * 0.5 + 0.5),
    4.0,
  );
  let shadow = mix(base.horizon_tint * 0.7, base.horizon_tint * 0.95, broad);
  let color = mix(shadow, base.mie_tint, saturate(sun_alignment * 0.42 + broad * 0.2));

  return AtmosphereLayerSample(color, alpha);
}
