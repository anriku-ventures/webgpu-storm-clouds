fn transform_density_vector(vector: vec3<f32>, context: CloudSampleContext) -> vec3<f32> {
  return profile_transform_sample_position(
    rotate_y(vector / context.scale, context),
    i32(round(cloud_uniforms.shape_variant)),
    cloud_uniforms.shape_shear,
  );
}

// Slab intersection confines expensive marching to the cloud volume
fn intersect_aabb(
  origin: vec3<f32>,
  direction: vec3<f32>,
  context: CloudSampleContext,
) -> vec2<f32> {
  let inverse_direction = 1.0 / direction;
  let t0 = (context.offset - context.bounds - origin) * inverse_direction;
  let t1 = (context.offset + context.bounds - origin) * inverse_direction;
  let near_values = min(t0, t1);
  let far_values = max(t0, t1);
  let near_distance = max(max(near_values.x, near_values.y), near_values.z);
  let far_distance = min(min(far_values.x, far_values.y), far_values.z);

  return vec2<f32>(near_distance, far_distance);
}

struct DensityRayBounds {
  occupied: vec2<f32>,
  sun_exit: vec3<f32>,
  sun_exit_slope: vec3<f32>,
  local_origin: vec3<f32>,
  local_direction: vec3<f32>,
  local_sun: vec3<f32>,
};

fn intersect_density_bounds(
  origin: vec3<f32>,
  direction: vec3<f32>,
  context: CloudSampleContext,
) -> DensityRayBounds {
  let local_origin = transform_density_vector(origin - context.offset, context) +
    context.sampling_motion;
  let local_direction = transform_density_vector(direction, context);

  // In texel space the animated warp and the trilinear filter can each reach beyond the box
  let size = vec3<f32>(textureDimensions(density_texture));
  let start = (0.5 + 0.5 * local_origin * DATA_ASPECT) * size - 0.5;
  let delta = 0.5 * local_direction * DATA_ASPECT * size;
  let margin = abs(cloud_uniforms.coordinate_warp) * 0.5 * DATA_ASPECT * size + 1.5;
  let lower = size - vec3<f32>(density_bounds.lower_from_end) - margin - start;
  let upper = vec3<f32>(density_bounds.upper) + margin - start;

  let parallel = delta == vec3<f32>(0.0);
  let outside = (lower > vec3<f32>(0.0)) | (upper < vec3<f32>(0.0));
  if (density_bounds.upper.x == 0u || any(parallel & outside)) {
    return DensityRayBounds(
      vec2<f32>(1.0, -1.0),
      vec3<f32>(0.0),
      vec3<f32>(0.0),
      local_origin,
      local_direction,
      vec3<f32>(0.0),
    );
  }
  let inverse = 1.0 / select(delta, vec3<f32>(1.0), parallel);
  let a = lower * inverse;
  let b = upper * inverse;
  let near_values = select(min(a, b), vec3<f32>(-1e20), parallel);
  let far_values = select(max(a, b), vec3<f32>(1e20), parallel);

  let occupied = vec2<f32>(
    max(max(near_values.x, near_values.y), near_values.z),
    min(min(far_values.x, far_values.y), far_values.z),
  );

  // The sunlight exit on each axis is linear in the distance along the view ray
  let local_sun = transform_density_vector(cloud_uniforms.sun_direction, context);
  let sun = 0.5 * local_sun * DATA_ASPECT * size;
  let moving = abs(sun) > vec3<f32>(0.00000001);
  let inverse_sun = 1.0 / select(vec3<f32>(1.0), sun, moving);
  let exit_face = select(lower, upper, sun >= vec3<f32>(0.0));
  let sun_exit = select(vec3<f32>(1e16), exit_face * inverse_sun, moving);
  let sun_exit_slope = select(vec3<f32>(0.0), -delta * inverse_sun, moving);

  return DensityRayBounds(
    occupied,
    sun_exit,
    sun_exit_slope,
    local_origin,
    local_direction,
    local_sun,
  );
}

fn inside_aabb(position: vec3<f32>, context: CloudSampleContext) -> bool {
  let local_position = position - context.offset;

  return all(local_position >= -context.bounds) && all(local_position <= context.bounds);
}

fn rotate_y(position: vec3<f32>, context: CloudSampleContext) -> vec3<f32> {
  return vec3<f32>(
    context.rotation_cosine * position.x - context.rotation_sine * position.z,
    position.y,
    context.rotation_sine * position.x + context.rotation_cosine * position.z,
  );
}

fn sample_density_with_context(position: vec3<f32>, context: CloudSampleContext) -> f32 {
  return sample_density_local(
    transform_density_vector(position - context.offset, context) + context.sampling_motion,
    context,
  );
}

// Sampling coordinates move inside a fixed box so art-directed screen placement stays stable
fn sample_density_local(local_position: vec3<f32>, context: CloudSampleContext) -> f32 {
  let seed = context.seed;
  let time = context.time;
  var sample_position = local_position;
  sample_position += cloud_uniforms.coordinate_warp * vec3<f32>(
    sin(sample_position.y * 5.1 + seed * 17.0 + time * 0.08) *
      sin(sample_position.z * 3.3 + 1.7 - time * 0.05),
    sin(sample_position.z * 4.2 + seed * 9.0 + time * 0.06) *
      sin(sample_position.x * 3.1 - time * 0.04),
    sin(sample_position.x * 4.7 + seed * 13.0 - time * 0.07) *
      sin(sample_position.y * 3.7 + 0.4 + time * 0.05),
  );

  let texture_position = 0.5 + 0.5 * sample_position * DATA_ASPECT;

  if (any(texture_position < vec3<f32>(0.0)) || any(texture_position > vec3<f32>(1.0))) {
    return 0.0;
  }

  let density = textureSampleLevel(
    density_texture,
    density_sampler,
    texture_position,
    0.0,
  ).r;

  return cloud_uniforms.density_scale * STORED_DENSITY_SCALE * density;
}

fn density_at_with_context(position: vec3<f32>, context: CloudSampleContext) -> f32 {
  if (!inside_aabb(position, context)) {
    return 0.0;
  }

  return sample_density_with_context(position, context);
}

fn henyey_greenstein(g: f32, cos_theta: f32) -> f32 {
  return (1.0 / (4.0 * PI)) *
    ((1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cos_theta, 1.5));
}

// Four attenuated lobes approximate repeated scattering without recursive rays
fn multiple_scattering(optical_depth: f32, cos_theta: f32) -> f32 {
  var radiance = 0.0;
  var attenuation = 1.0;
  var contribution = 1.0;
  var phase_attenuation = 1.0;
  var scattering_order_weight = 1.0;

  for (var index = 0; index < 4; index += 1) {
    let phase = mix(
      henyey_greenstein(-0.1 * phase_attenuation, cos_theta),
      henyey_greenstein(0.3 * phase_attenuation, cos_theta),
      0.7,
    );
    radiance += scattering_order_weight * contribution * phase *
      exp(-SIGMA_T * optical_depth * attenuation);
    attenuation *= 0.2;
    contribution *= 0.5;
    phase_attenuation *= 0.5;
    scattering_order_weight *= profile_multiple_scattering_weight();
  }

  return radiance;
}

fn normalized_cloud_height(position: vec3<f32>, context: CloudSampleContext) -> f32 {
  let local_y = position.y - context.offset.y;

  // March bounds include transformed sampling support without changing the lighting profile
  let half_height = AABB_SCALE.y * context.scale.y;

  return saturate((local_y + half_height) / (2.0 * half_height));
}

// A short secondary march provides self-shadowing and silver edge response
fn light_ray(
  position: vec3<f32>,
  local_position: vec3<f32>,
  local_sun: vec3<f32>,
  occupied_exit: f32,
  cos_theta: f32,
  context: CloudSampleContext,
) -> LightResult {
  let intersections = intersect_aabb(position, cloud_uniforms.sun_direction, context);

  // Every sample lands inside the occupied bounds, where the density that casts shadows is
  let distance_to_exit = min(max(intersections.y, 0.001), occupied_exit);
  let step_size = distance_to_exit / f32(LIGHT_STEPS);
  var optical_depth = 0.0;

  for (var index = 0; index < LIGHT_STEPS; index += 1) {
    let distance_to_sample = (f32(index) + 0.5) * step_size;
    let sample_position = position + cloud_uniforms.sun_direction * distance_to_sample;
    let sample_density = sample_density_local(
      local_position + local_sun * distance_to_sample,
      context,
    );
    optical_depth += sample_density * profile_extinction_multiplier(
      sample_density,
      normalized_cloud_height(sample_position, context),
    );
  }

  optical_depth *= step_size;
  let beers_law = multiple_scattering(optical_depth, cos_theta);
  let powder = 2.0 * (1.0 - exp(-optical_depth * 2.0 * SIGMA_T));
  let radiance = mix(beers_law * powder, beers_law, 0.5 + 0.5 * cos_theta);
  let visibility = exp(-SIGMA_T * optical_depth);

  return LightResult(radiance, visibility);
}

// Front-to-back integration keeps cloud radiance and Beer-Lambert transmittance paired
fn march_cloud(
  origin: vec3<f32>,
  direction: vec3<f32>,
  offset: f32,
  context: CloudSampleContext,
) -> RayResult {
  let intersections = intersect_aabb(origin, direction, context);
  var result = RayResult(
    vec3<f32>(0.0),
    vec3<f32>(0.0),
    1.0,
    0.0,
    0.0,
    0.0,
    vec3<f32>(0.0),
    vec3<f32>(0.0),
  );

  if (intersections.y <= max(intersections.x, 0.0)) {
    return result;
  }

  let start = max(intersections.x, 0.0001);
  let bounds = intersect_density_bounds(origin, direction, context);
  let occupied = bounds.occupied;
  if (occupied.y < start || occupied.x > intersections.y || occupied.x > occupied.y) {
    return result;
  }

  let total_distance = intersections.y - start;
  let step_size = total_distance / f32(PRIMARY_STEPS);
  var distance_along_ray = start + step_size * offset;
  let cos_theta = dot(direction, cloud_uniforms.sun_direction);
  let phase = profile_phase(cos_theta);
  let sun_light =
    cloud_uniforms.sun_strength * profile_sun_strength() * profile_sun_color();

  // Advance by the original step so every contributing sample keeps its exact position
  var first = 0;
  for (; first < PRIMARY_STEPS && distance_along_ray < occupied.x; first += 1) {
    distance_along_ray += step_size;
  }
  var light: LightResult;
  for (var index = first; index < PRIMARY_STEPS; index += 1) {
    if (distance_along_ray > occupied.y) {
      break;
    }

    let position = origin + direction * distance_along_ray;

    // The density transform is affine, so samples advance along a precomputed local ray
    let local_position = bounds.local_origin + bounds.local_direction * distance_along_ray;
    let density = sample_density_local(local_position, context);

    if (density > 0.0001) {
      let normalized_height = normalized_cloud_height(position, context);
      let sample_sigma_s = SIGMA_S * density;
      let sample_sigma_t = SIGMA_T * density *
        profile_extinction_multiplier(density, normalized_height);

      // Reuse the last sunlight sample once the nearer cloud blocks 95% of the view ray
      if (CLOUD_DEBUG_ACTIVE || result.transmittance >= 0.05) {
        let sun_exit = bounds.sun_exit + bounds.sun_exit_slope * distance_along_ray;
        let occupied_exit = max(0.0, min(min(sun_exit.x, sun_exit.y), sun_exit.z)) + 0.00001;
        light = light_ray(
          position,
          local_position,
          bounds.local_sun,
          occupied_exit,
          cos_theta,
          context,
        );
      }

      var ambient = profile_ambient(position, normalized_height, density, light.visibility);
      var direct = sun_light * phase * light.radiance;

      if (cloud_uniforms.sun_break_falloff > 0.0) {
        // The break lights whatever the viewer sees around its center, at any depth within the bank
        let from_center = position - cloud_uniforms.sun_break_center;
        let sight = normalize(cloud_uniforms.sun_break_center - cloud_uniforms.camera_position);
        let across = from_center - sight * dot(from_center, sight);
        let lit = exp(-dot(across, across) * cloud_uniforms.sun_break_falloff);

        // Sunlit cloud reads warmer than the sky-lit cloud around it
        let tint = mix(
          vec3<f32>(1.0),
          vec3<f32>(1.0, 0.925, 0.8),
          lit * cloud_uniforms.sun_break_warmth,
        );

        direct *= (cloud_uniforms.sun_break_surround + cloud_uniforms.sun_break_sun * lit) * tint;
        ambient *= (cloud_uniforms.sun_break_shade + cloud_uniforms.sun_break_fill * lit) * tint;
      }

      var inscatter = ambient + direct;
      inscatter *= sample_sigma_s;
      let transmittance = exp(-sample_sigma_t * step_size);

      // Analytic homogeneous integration stays stable when extinction approaches zero
      let transport = result.transmittance * (1.0 - transmittance) / max(sample_sigma_t, 1e-5);
      result.radiance += transport * inscatter;

      if (context.emission > 0.0) {
        result.emission += transport * profile_emission(position, context) * sample_sigma_s;
      }

      if (CLOUD_DEBUG_ACTIVE && cloud_uniforms.debug_mode >= 0.5) {
        // Debug accumulators compile out of production pipelines through the override constant
        let density_weight = density * step_size;
        result.integrated_density += density_weight;
        result.light_visibility += light.visibility * density_weight;
        result.light_visibility_weight += density_weight;
        result.ambient_radiance += transport * ambient * sample_sigma_s;
        result.direct_radiance += transport * direct * sample_sigma_s;
      }

      result.transmittance *= transmittance;

      // Stop once the remaining RGB contribution falls below roughly one 8-bit display step
      if (result.transmittance <= 0.001 / sqrt(3.0)) {
        result.transmittance = 0.0;
        return result;
      }
    }
    distance_along_ray += step_size;
  }

  return result;
}
