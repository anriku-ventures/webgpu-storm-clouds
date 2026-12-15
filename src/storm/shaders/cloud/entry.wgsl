struct CloudOutput {
  @location(0) color: vec4<f32>,
  @location(1) emission: vec4<f32>,
};

// Cloud passes stay linear and premultiplied so one final composite owns display conversion
@fragment
fn fragment_main(@builtin(position) fragment_position: vec4<f32>) -> CloudOutput {
  let direction = view_direction(fragment_position);

  // Interleaved starts break up coherent depth bands, and shifting them each frame lets history average the grain away
  let shifted_pixel = fragment_position.xy +
    cloud_uniforms.seed * vec2<f32>(4093.0, 8191.0) +
    cloud_uniforms.jitter_frame * 5.588238;
  let pixel_noise = fract(
    52.9829189 * fract(dot(shifted_pixel, vec2<f32>(0.06711056, 0.00583715)))
  );

  let offset = mix(0.5, pixel_noise, cloud_uniforms.ray_jitter);
  let context = cloud_sample_context();
  let cloud = march_cloud(cloud_uniforms.camera_position, direction, offset, context);
  let cloud_alpha = saturate(1.0 - cloud.transmittance);

  // Numeric debug ranges mirror CLOUD_DEBUG_VALUES in the TypeScript uniform packer
  if (CLOUD_DEBUG_ACTIVE && cloud_uniforms.debug_mode >= 0.5) {
    // Debug views emit nothing but still hide the glow of the clouds behind them
    let occlusion = vec4<f32>(vec3<f32>(0.0), cloud_alpha);
    var debug_value = cloud_alpha;

    if (cloud_uniforms.debug_mode >= 1.5 && cloud_uniforms.debug_mode < 2.5) {
      debug_value = cloud.transmittance;
    } else if (cloud_uniforms.debug_mode >= 2.5 && cloud_uniforms.debug_mode < 3.5) {
      debug_value = cloud.light_visibility / max(cloud.light_visibility_weight, 1e-5);
    } else if (cloud_uniforms.debug_mode >= 3.5 && cloud_uniforms.debug_mode < 4.5) {
      debug_value = 1.0 - exp(-cloud.integrated_density * cloud_uniforms.debug_scale);
    } else if (cloud_uniforms.debug_mode >= 4.5) {
      let debug_radiance = select(
        cloud.ambient_radiance,
        cloud.direct_radiance,
        cloud_uniforms.debug_mode >= 5.5,
      ) * cloud_uniforms.exposure * cloud_uniforms.debug_scale;

      return CloudOutput(vec4<f32>(debug_radiance, cloud_alpha), occlusion);
    }

    return CloudOutput(vec4<f32>(vec3<f32>(debug_value * cloud_alpha), cloud_alpha), occlusion);
  }

  // Emission shares the cloud's coverage so nearer clouds hide the glow of those behind them
  let radiance = cloud.radiance * cloud_uniforms.exposure;
  let emission = cloud.emission * cloud_uniforms.exposure;
  let opacity = saturate(cloud_uniforms.opacity);
  let aerial_perspective = saturate(cloud_uniforms.aerial_perspective);

  if (opacity >= 0.9999 && aerial_perspective <= 0.0001) {
    return CloudOutput(vec4<f32>(radiance, cloud_alpha), vec4<f32>(emission, cloud_alpha));
  }

  // Role depth is applied to the existing linear HDR premultiplied result
  let fragment_retention = smoothstep(0.025, 0.16, cloud_alpha);
  let aerial_alpha = cloud_alpha * opacity * mix(
    1.0,
    fragment_retention,
    aerial_perspective * 0.9,
  );
  let retained = aerial_alpha / max(cloud_alpha, 0.0001);
  let aerial_radiance = mix(
    radiance * retained,
    profile_aerial_tint() * aerial_alpha,
    aerial_perspective,
  );

  return CloudOutput(
    vec4<f32>(aerial_radiance, aerial_alpha),
    vec4<f32>(emission * retained * (1.0 - aerial_perspective), aerial_alpha),
  );
}
