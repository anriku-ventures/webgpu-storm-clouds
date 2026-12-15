struct CompositeUniforms {
  resolution: vec2<f32>,
  exposure: f32,
  padding: f32,
  frame_index: f32,
  seed: f32,
  dither_strength: f32,
  gamma: f32,
  contrast: f32,
  saturation: f32,
  vignette: f32,
  grade_padding: f32,
};

@group(0) @binding(0) var<uniform> composite_uniforms: CompositeUniforms;
@group(0) @binding(1) var hdr_scene: texture_2d<f32>;

fn aces_film(value: vec3<f32>) -> vec3<f32> {
  return clamp(
    (value * (2.51 * value + 0.03)) / (value * (2.43 * value + 0.59) + 0.14),
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );
}

// Display conversion happens once after every linear HDR layer has been blended
@fragment
fn composite_fragment_main(
  @builtin(position) fragment_position: vec4<f32>,
) -> @location(0) vec4<f32> {
  let scene = textureLoad(hdr_scene, vec2<i32>(fragment_position.xy), 0);
  let source_alpha = saturate(scene.a);

  var straight_color = scene.rgb / max(source_alpha, 0.0001);

  // Corners darken in scene light so the falloff keeps its hue through the tone curve
  let centered = fragment_position.xy / composite_uniforms.resolution * 2.0 - 1.0;
  straight_color *= 1.0 - composite_uniforms.vignette * smoothstep(0.55, 1.5, length(centered));

  // Tone-map the blended HDR scene for the opaque canvas output
  straight_color = aces_film(straight_color * composite_uniforms.exposure);
  straight_color = pow(
    max(straight_color, vec3<f32>(0.0)),
    vec3<f32>(1.0 / max(composite_uniforms.gamma, 0.0001)),
  );

  // Contrast and saturation grade the display image, and each is an exact identity at zero
  straight_color = mix(
    straight_color,
    straight_color * straight_color * (3.0 - 2.0 * straight_color),
    composite_uniforms.contrast,
  );

  let luma = dot(straight_color, vec3<f32>(0.2126, 0.7152, 0.0722));
  straight_color = mix(vec3<f32>(luma), straight_color, 1.0 + composite_uniforms.saturation);

  let dither = (
    hash12(
      fragment_position.xy +
      vec2<f32>(composite_uniforms.seed * 4096.0, composite_uniforms.frame_index * 0.754)
    ) - 0.5
  ) * composite_uniforms.dither_strength / 255.0;

  // Frame-varying one-LSB noise hides gradient bands without becoming a visible texture
  straight_color = clamp(straight_color + vec3<f32>(dither), vec3<f32>(0.0), vec3<f32>(1.0));

  return vec4<f32>(straight_color, 1.0);
}
