fn cirrus_layer(
  screen: vec2<f32>,
  weather_space: vec2<f32>,
  weather_warp: vec2<f32>,
) -> AtmosphereLayerSample {
  let base = atmosphere_uniforms.base;
  let vertical = smoothstep(-0.62, -0.02, screen.y) *
    (1.0 - smoothstep(0.78, 1.08, screen.y));

  // The band mask multiplies every wisp, so a zero skips all four fields
  if (vertical == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let patches = atmosphere_fbm(
    weather_space * vec2<f32>(0.28, 0.46) + weather_warp * 0.55 + vec2<f32>(8.2, -1.3)
  );
  let patch_coverage = smoothstep(0.46, 0.7, patches);

  // Wisps only exist inside patches
  if (patch_coverage == 0.0) {
    return AtmosphereLayerSample(vec3<f32>(0.0), 0.0);
  }

  let drift = vec2<f32>(base.time * base.cirrus_speed, -base.time * base.cirrus_speed * 0.38);
  let coordinates_a = vec2<f32>(
    weather_space.x * 0.42 + weather_space.y * 0.2,
    weather_space.y * 2.6 - weather_space.x * 0.75,
  ) + weather_warp * vec2<f32>(1.1, 0.72) + drift + vec2<f32>(1.8, 3.7);
  let coordinates_b = vec2<f32>(
    weather_space.x * 0.36 - weather_space.y * 0.22,
    weather_space.y * 2.3 + weather_space.x * 0.65,
  ) + weather_warp.yx * vec2<f32>(0.72, 0.9) - drift * 0.7 + vec2<f32>(-3.4, 6.8);
  let sheet_a = atmosphere_fbm(coordinates_a);
  let sheet_b = atmosphere_fbm(coordinates_b);
  let erosion = atmosphere_fbm(coordinates_a * 3.2 + vec2<f32>(4.7, -2.1));
  let wisp_a = smoothstep(0.57, 0.75, sheet_a) * mix(0.28, 1.0, erosion);
  let wisp_b = smoothstep(0.59, 0.77, sheet_b) * mix(0.34, 0.82, 1.0 - erosion);
  let wisps = max(wisp_a * 0.72, wisp_b * 0.46) * patch_coverage;
  let alpha = saturate(wisps * vertical * base.cirrus_strength * 0.78);
  let view_direction = atmosphere_view_direction(screen);
  let sun_alignment = pow(
    saturate(dot(view_direction, base.sun_direction) * 0.5 + 0.5),
    5.0,
  );
  let shadow_color = mix(base.horizon_tint * 0.9, vec3<f32>(0.82, 0.87, 0.9), erosion);
  let color = mix(shadow_color, base.mie_tint, saturate(sun_alignment * 0.55 + erosion * 0.22));

  return AtmosphereLayerSample(color, alpha);
}
