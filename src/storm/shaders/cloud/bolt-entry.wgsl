// A bolt lasts a few frames, so it is drawn live over the resolved clouds instead of entering their history
@fragment
fn bolt_fragment_main(@builtin(position) fragment_position: vec4<f32>) -> @location(0) vec4<f32> {
  let effect = profile_effect(
    cloud_uniforms.camera_position,
    view_direction(fragment_position),
    cloud_sample_context(),
  );

  return vec4<f32>(effect.radiance, saturate(effect.alpha));
}
