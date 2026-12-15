// This layout is packed by packResolveUniforms
struct ResolveUniforms {
  time: f32,
  lightning_enabled: f32,
  lightning_seed: f32,
  padding: f32,
};

@group(0) @binding(0) var<uniform> resolve_uniforms: ResolveUniforms;
@group(0) @binding(1) var history_color: texture_2d<f32>;
@group(0) @binding(2) var history_emission: texture_2d<f32>;
@group(0) @binding(3) var atmosphere_texture: texture_2d<f32>;
@group(0) @binding(4) var atmosphere_sampler: sampler;

// Accumulated clouds meet the current flash here so lightning stays as sharp in time as the bolt
@fragment
fn resolve_fragment_main(
  @builtin(position) fragment_position: vec4<f32>,
) -> @location(0) vec4<f32> {
  let pixel = vec2<i32>(fragment_position.xy);
  let color = textureLoad(history_color, pixel, 0);
  let flash = lightning_state(
    resolve_uniforms.time,
    resolve_uniforms.lightning_enabled,
    resolve_uniforms.lightning_seed,
  ).cloud_flash;

  let cloud = color.rgb + textureLoad(history_emission, pixel, 0).rgb * flash;

  // The sky is rendered smaller than the scene and stretched under the premultiplied clouds
  let sky = textureSampleLevel(
    atmosphere_texture,
    atmosphere_sampler,
    fragment_position.xy / vec2<f32>(textureDimensions(history_color)),
    0.0,
  ).rgb;

  return vec4<f32>(cloud + sky * (1.0 - color.a), 1.0);
}
