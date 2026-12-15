// This shared prefix must remain byte-for-byte aligned with packAtmosphereUniforms
struct BaseAtmosphereUniforms {
  resolution: vec2<f32>,
  time: f32,
  seed: f32,
  camera_forward: vec3<f32>,
  fov: f32,
  camera_right: vec3<f32>,
  exposure: f32,
  camera_up: vec3<f32>,
  luminance_variation: f32,
  sun_direction: vec3<f32>,
  sun_strength: f32,
  rayleigh_tint: vec3<f32>,
  rayleigh_strength: f32,
  mie_tint: vec3<f32>,
  mie_strength: f32,
  horizon_tint: vec3<f32>,
  horizon_strength: f32,
  mie_anisotropy: f32,
  multiple_scattering_strength: f32,
  sun_haze_strength: f32,
  cirrus_strength: f32,
  distant_cloud_strength: f32,
  cirrus_speed: f32,
  distant_cloud_speed: f32,
  layer_mode: f32,
  debug: vec4<f32>,
};

struct AtmosphereLayerSample {
  color: vec3<f32>,
  alpha: f32,
};

fn atmosphere_noise(value: vec2<f32>) -> f32 {
  let cell = floor(value);
  let local = fract(value);

  // Cubic interpolation removes hard cell boundaries from low-frequency weather layers
  let blend = local * local * (3.0 - 2.0 * local);

  return mix(
    mix(hash12(cell), hash12(cell + vec2<f32>(1.0, 0.0)), blend.x),
    mix(
      hash12(cell + vec2<f32>(0.0, 1.0)),
      hash12(cell + vec2<f32>(1.0, 1.0)),
      blend.x,
    ),
    blend.y,
  );
}

fn atmosphere_fbm(value: vec2<f32>) -> f32 {
  var point = value;
  var amplitude = 0.54;
  var total = 0.0;
  var weight = 0.0;
  for (var octave = 0; octave < 4; octave += 1) {
    total += atmosphere_noise(point) * amplitude;
    weight += amplitude;

    // Rotate and scale each octave so cirrus and haze do not inherit grid-aligned repetition
    point = vec2<f32>(
      point.x * 1.82 + point.y * 1.07,
      -point.x * 1.07 + point.y * 1.82,
    ) + vec2<f32>(3.1, -1.7);
    amplitude *= 0.5;
  }

  return total / weight;
}

fn blend_atmosphere_layer(
  background: vec3<f32>,
  layer: AtmosphereLayerSample,
) -> vec3<f32> {
  return mix(background, layer.color, saturate(layer.alpha));
}

fn premultiplied_layer(layer: AtmosphereLayerSample) -> vec4<f32> {
  // Isolated debug and rain passes use the same source-over contract as the HDR scene
  let alpha = saturate(layer.alpha);

  return vec4<f32>(layer.color * alpha * atmosphere_uniforms.base.exposure, alpha);
}

fn blend_premultiplied(background: vec4<f32>, foreground: vec4<f32>) -> vec4<f32> {
  return foreground + background * (1.0 - foreground.a);
}

fn atmosphere_weather_warp(weather_space: vec2<f32>) -> vec2<f32> {
  let base = atmosphere_uniforms.base;
  // Slow seeded domain distortion keeps all atmosphere layers related without moving in lockstep
  let coordinates = weather_space * vec2<f32>(0.22, 0.43) +
    vec2<f32>(base.seed * 3.7, base.time * 0.0012);

  return vec2<f32>(
    atmosphere_fbm(coordinates + vec2<f32>(1.9, -4.2)),
    atmosphere_fbm(coordinates + vec2<f32>(-5.6, 2.8)),
  ) - 0.5;
}
