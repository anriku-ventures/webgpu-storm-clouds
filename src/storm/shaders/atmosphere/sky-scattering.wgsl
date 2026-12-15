fn atmosphere_view_direction(screen: vec2<f32>) -> vec3<f32> {
  let base = atmosphere_uniforms.base;
  let aspect = base.resolution.x / base.resolution.y;
  let tangent = tan(base.fov * 0.5);
  return normalize(
    base.camera_forward +
    base.camera_right * screen.x * tangent * aspect +
    base.camera_up * screen.y * tangent
  );
}

fn rayleigh_phase(mu: f32) -> f32 {
  return 3.0 / (16.0 * PI) * (1.0 + mu * mu);
}

fn atmosphere_hg(g: f32, mu: f32) -> f32 {
  let denominator = pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5);

  return (1.0 - g * g) / (4.0 * PI * denominator);
}

// Angular scattering and horizon depth keep the compact hero sky coherent with cloud lighting
fn evaluate_clear_sky(
  view_direction: vec3<f32>,
  weather_space: vec2<f32>,
) -> vec3<f32> {
  let base = atmosphere_uniforms.base;
  let mu = clamp(dot(view_direction, base.sun_direction), -1.0, 1.0);
  let sky_height = saturate(view_direction.y * 1.5 + 0.56);

  // The bounded hero looks slightly above its artistic horizon, which sits near the lower edge
  let horizon = exp(-abs(view_direction.y + 0.3) * 5.2);

  let rayleigh = rayleigh_phase(mu);
  let mie = atmosphere_hg(base.mie_anisotropy, mu);
  let molecular = base.rayleigh_tint * base.rayleigh_strength *
    mix(0.46, 0.24, sky_height) * (0.7 + rayleigh * 6.0);
  let horizon_scatter = base.horizon_tint * base.horizon_strength * horizon *
    mix(0.92, 1.18, saturate(base.sun_direction.y));
  let sun_haze = pow(saturate(mu * 0.5 + 0.5), 8.0) * base.sun_haze_strength;
  let aerosol = base.mie_tint * base.mie_strength *
    (mie * 2.4 + sun_haze) * mix(0.7, 1.25, horizon);
  let multiple_fill = base.rayleigh_tint * base.multiple_scattering_strength *
    mix(0.12, 0.42, horizon);
  let variation = atmosphere_fbm(
    weather_space * vec2<f32>(0.16, 0.34) + vec2<f32>(2.7, 7.1)
  ) - 0.5;

  return (molecular + horizon_scatter + aerosol + multiple_fill) *
    (1.0 + variation * base.luminance_variation * 0.52) * base.sun_strength * 0.0055;
}

fn haze_layer(
  screen: vec2<f32>,
  weather_space: vec2<f32>,
) -> AtmosphereLayerSample {
  let base = atmosphere_uniforms.base;
  let view_direction = atmosphere_view_direction(screen);
  let horizon = exp(-abs(view_direction.y + 0.3) * 6.2);
  let sun_alignment = pow(
    saturate(dot(view_direction, base.sun_direction) * 0.5 + 0.5),
    7.0,
  );
  let haze_noise = atmosphere_fbm(
    weather_space * vec2<f32>(0.2, 0.29) + vec2<f32>(-4.1, 5.8)
  );
  let alpha = horizon * (0.035 + sun_alignment * 0.11) * mix(0.72, 1.0, haze_noise);
  let color = mix(base.horizon_tint, base.mie_tint, sun_alignment * 0.72);

  return AtmosphereLayerSample(color, alpha);
}
