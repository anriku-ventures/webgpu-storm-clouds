struct StormAtmosphereParameters {
  transition_and_extent: vec4<f32>,
  weather_controls: vec4<f32>,
  rain_and_boundary: vec4<f32>,
  inflow_target_and_extent: vec4<f32>,
  flow_controls: vec4<f32>,
  layer_strengths: vec4<f32>,
};

struct StormAtmosphereUniforms {
  base: BaseAtmosphereUniforms,
  storm: StormAtmosphereParameters,
};

@group(0) @binding(0) var<uniform> atmosphere_uniforms: StormAtmosphereUniforms;

@fragment
fn atmosphere_fragment_main(
  @builtin(position) fragment_position: vec4<f32>,
) -> @location(0) vec4<f32> {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  var screen = fragment_position.xy / base.resolution * 2.0 - 1.0;
  screen.y = -screen.y;
  let aspect_ratio = base.resolution.x / base.resolution.y;
  let weather_space = vec2<f32>(screen.x * aspect_ratio, screen.y);

  // Flow uses normalized screen space before returning to aspect-correct weather coordinates
  let flow_screen = backtrace_storm_flow(screen);

  let flow_weather_space = vec2<f32>(flow_screen.x * aspect_ratio, flow_screen.y);
  let weather_warp = atmosphere_weather_warp(weather_space);
  let state = lightning_state(base.time, storm.weather_controls.y, base.debug.y);
  let view_direction = atmosphere_view_direction(screen);
  let sky = evaluate_clear_sky(view_direction, weather_space);
  let haze = haze_layer(screen, weather_space);
  let cirrus = cirrus_layer(screen, flow_weather_space, weather_warp);
  let distant_clouds = distant_cloud_layer(screen, flow_weather_space, weather_warp);
  let inflow_bands = feeder_band_layer(
    screen,
    flow_screen,
    flow_weather_space,
    weather_warp,
  );
  let storm_fields = build_storm_fields(screen, flow_weather_space, weather_warp);
  let storm_veil = broad_storm_veil_layer(storm_fields);
  let storm_mass = local_storm_mass_layer(screen, storm_fields);
  let flash = lightning_flash_layer(storm_fields, state);
  let rain = rain_layers(
    screen,
    weather_space,
    storm_fields.front_mask,
    storm_fields.combined,
    state,
  );

  // The top-level rain mode returns both precipitation components over transparency
  if (base.layer_mode > 3.5) {
    return blend_premultiplied(rain.veil, rain.streaks);
  }

  let debug_layer = base.debug.x;

  // Numeric ranges mirror the TypeScript debug enum packed into the shared uniform prefix
  if (debug_layer > 0.5 && debug_layer < 1.5) {
    return vec4<f32>(sky * base.exposure, 1.0);
  }
  if (debug_layer > 1.5 && debug_layer < 2.5) {
    return premultiplied_layer(haze);
  }
  if (debug_layer > 2.5 && debug_layer < 3.5) {
    return premultiplied_layer(cirrus);
  }
  if (debug_layer > 3.5 && debug_layer < 4.5) {
    return premultiplied_layer(distant_clouds);
  }
  if (debug_layer > 4.5 && debug_layer < 5.5) {
    return premultiplied_layer(inflow_bands);
  }
  if (debug_layer > 5.5 && debug_layer < 6.5) {
    return premultiplied_layer(storm_veil);
  }
  if (debug_layer > 6.5 && debug_layer < 7.5) {
    return premultiplied_layer(storm_mass);
  }
  if (debug_layer > 7.5 && debug_layer < 8.5) {
    return rain.veil;
  }
  if (debug_layer > 8.5 && debug_layer < 9.5) {
    return rain.streaks;
  }
  if (debug_layer > 9.5) {
    return premultiplied_layer(flash);
  }

  // Blend broad depth cues first and reserve local mass and lightning for the foreground read
  var atmosphere = blend_atmosphere_layer(sky, haze);
  atmosphere = blend_atmosphere_layer(atmosphere, cirrus);
  atmosphere = blend_atmosphere_layer(atmosphere, distant_clouds);
  atmosphere = blend_atmosphere_layer(atmosphere, storm_veil);
  atmosphere = blend_atmosphere_layer(atmosphere, inflow_bands);
  atmosphere = blend_atmosphere_layer(atmosphere, storm_mass);
  atmosphere = blend_atmosphere_layer(atmosphere, flash);

  // Atmosphere isolation excludes rain while the normal pass composites both rain components
  if (base.layer_mode < 0.5) {
    atmosphere = atmosphere * (1.0 - rain.veil.a) + rain.veil.rgb;
    let normal_streak_weight = 0.02 + state.atmosphere_flash * 0.12;
    let normal_streaks = rain.streaks * normal_streak_weight;
    atmosphere = atmosphere * (1.0 - normal_streaks.a) + normal_streaks.rgb;
  }

  return vec4<f32>(atmosphere * base.exposure, 1.0);
}
