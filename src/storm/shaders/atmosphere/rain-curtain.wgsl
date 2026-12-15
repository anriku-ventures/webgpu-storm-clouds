struct RainLayers {
  veil: vec4<f32>,
  streaks: vec4<f32>,
};

fn sd_segment(point: vec2<f32>, start: vec2<f32>, end: vec2<f32>) -> f32 {
  let segment = end - start;
  let projection = saturate(dot(point - start, segment) / max(dot(segment, segment), 1e-6));
  return length(point - (start + segment * projection));
}

// Each sparse cell owns one varied capsule so the rain never resolves into fixed columns
fn rain_streak_layer(
  rain_position: vec2<f32>,
  cell_size: vec2<f32>,
  fall_speed: f32,
  layer_slant: f32,
  occupancy: f32,
  salt: f32,
) -> f32 {
  let base = atmosphere_uniforms.base;
  var animated_position = rain_position;
  animated_position.x += animated_position.y * layer_slant;
  animated_position.y -= base.time * fall_speed;

  let cell = floor(animated_position / cell_size);
  let local = animated_position - (cell + 0.5) * cell_size;
  let random = hash31(
    hash12(cell + vec2<f32>(base.seed * 79.3, salt)) * 4096.0 + salt
  );
  let detail = hash12(cell.yx + vec2<f32>(salt * 3.17, base.seed * 113.0));
  let presence = step(1.0 - occupancy, random.x);
  let center = (random.yz - 0.5) * cell_size * vec2<f32>(0.72, 0.58);
  let streak_length = mix(cell_size.y * 0.16, cell_size.y * 0.52, detail);
  let individual_slant = (random.y - 0.5) * 0.07;
  let segment_delta = vec2<f32>(individual_slant * streak_length, streak_length) * 0.5;
  let distance_to_streak = sd_segment(local, center - segment_delta, center + segment_delta);
  let streak_width = mix(0.00055, 0.00135, random.z);
  let antialias = max(fwidth(distance_to_streak) * 1.35, 0.00045);
  let capsule = 1.0 - smoothstep(streak_width, streak_width + antialias, distance_to_streak);

  return capsule * presence * mix(0.38, 1.0, detail);
}

fn rain_envelope(
  screen: vec2<f32>,
  rain_position: vec2<f32>,
  front_mask: f32,
) -> f32 {
  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let upper_fade = smoothstep(
    -storm.flow_controls.w - 0.16,
    -storm.flow_controls.w + 0.12,
    rain_position.y,
  );
  let lower_fade = 1.0 - smoothstep(0.82, 1.08, rain_position.y);
  let front_coverage = smoothstep(0.04, 0.5, front_mask);

  // Every factor multiplies the envelope, so a zero skips the breakup field
  if (front_coverage == 0.0 || upper_fade == 0.0 || lower_fade == 0.0) {
    return 0.0;
  }

  let lateral_breakup = atmosphere_fbm(
    vec2<f32>(rain_position.x * 0.44, rain_position.y * 0.28) +
    vec2<f32>(base.seed * 7.1, -2.4)
  );
  let shaft_distance = abs(
    screen.x -
    storm.inflow_target_and_extent.x +
    (lateral_breakup - 0.5) * 0.24
  );
  let shaft_width = storm.inflow_target_and_extent.z;

  // Constrain precipitation beneath the local storm mass rather than across the whole front
  let irregular_edge = 1.0 - smoothstep(shaft_width * 0.3, shaft_width * 0.5, shaft_distance);

  return front_coverage * irregular_edge * upper_fade * lower_fade;
}

// The broad veil supplies most of the precipitation read and leaves irregular atmospheric gaps
fn rain_precipitation_veil(
  rain_position: vec2<f32>,
  envelope: f32,
  weather_space: vec2<f32>,
  storm_field: f32,
  state: LightningState,
) -> vec4<f32> {
  if (envelope == 0.0) {
    return vec4<f32>(0.0);
  }

  let base = atmosphere_uniforms.base;
  let storm = atmosphere_uniforms.storm;
  let broad = atmosphere_fbm(
    vec2<f32>(weather_space.x * 0.46, rain_position.y * 0.34) +
    vec2<f32>(base.seed * 5.3, -base.time * 0.018)
  );
  let lateral_warp = (broad - 0.5) * 0.46 + rain_position.y * 0.035;
  let broad_shafts = atmosphere_fbm(
    vec2<f32>(
      weather_space.x * 0.72 + lateral_warp,
      rain_position.y * 0.22 + base.seed * 8.9 - 3.7,
    )
  );
  let shaft_variation = atmosphere_fbm(
    vec2<f32>(
      weather_space.x * 1.75 + lateral_warp * 1.1,
      rain_position.y * 0.4 + base.seed * 13.7 + 5.1,
    )
  );
  let vertical = broad_shafts * 0.72 + shaft_variation * 0.28;
  let veil_field = broad * 0.28 + vertical * 0.58 + storm_field * 0.14;
  let veil_density = smoothstep(0.28, 0.68, veil_field);
  let alpha = envelope * storm.weather_controls.z *
    mix(0.16, 0.72, veil_density) * 0.96;
  let flash = state.atmosphere_flash * storm.rain_and_boundary.z;
  let color = mix(
    vec3<f32>(0.09, 0.14, 0.2),
    vec3<f32>(0.28, 0.43, 0.6),
    saturate(flash * 0.56),
  );

  return vec4<f32>(color * alpha, alpha);
}

// A few depth layers add motion cues while remaining subordinate to the broad veil
fn rain_streak_layer_group(
  rain_position: vec2<f32>,
  envelope: f32,
  state: LightningState,
) -> vec4<f32> {
  let storm = atmosphere_uniforms.storm;
  let far_streaks = rain_streak_layer(
    rain_position,
    vec2<f32>(0.065, 0.12),
    0.72,
    0.04,
    0.28,
    11.7,
  );
  let middle_streaks = rain_streak_layer(
    rain_position + vec2<f32>(0.037, 0.021),
    vec2<f32>(0.095, 0.18),
    0.96,
    0.07,
    0.24,
    29.3,
  );
  let near_streaks = rain_streak_layer(
    rain_position + vec2<f32>(-0.061, 0.045),
    vec2<f32>(0.145, 0.27),
    1.18,
    0.1,
    0.06,
    47.9,
  );
  let streak_field = saturate(far_streaks * 0.5 + middle_streaks * 0.45 + near_streaks * 0.3);
  let alpha = envelope * storm.weather_controls.z * streak_field * 0.065;
  let flash = state.atmosphere_flash * storm.rain_and_boundary.z;
  let color = mix(
    vec3<f32>(0.28, 0.39, 0.5),
    vec3<f32>(0.66, 0.79, 0.92),
    saturate(0.16 + flash * 0.68),
  );

  return vec4<f32>(color * alpha, alpha);
}

fn rain_layers(
  screen: vec2<f32>,
  weather_space: vec2<f32>,
  front_mask: f32,
  storm_field: f32,
  state: LightningState,
) -> RainLayers {
  let base = atmosphere_uniforms.base;
  let aspect_ratio = base.resolution.x / base.resolution.y;
  let rain_position = vec2<f32>(screen.x * aspect_ratio, -screen.y);
  let envelope = rain_envelope(screen, rain_position, front_mask);

  return RainLayers(
    rain_precipitation_veil(rain_position, envelope, weather_space, storm_field, state),
    rain_streak_layer_group(rain_position, envelope, state),
  );
}
