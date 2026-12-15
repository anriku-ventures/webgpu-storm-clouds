@group(0) @binding(0) var current_color: texture_2d<f32>;
@group(0) @binding(1) var current_emission: texture_2d<f32>;

struct AccumulateOutput {
  @location(0) color: vec4<f32>,
  @location(1) emission: vec4<f32>,
};

// The blend constant of the pass weighs this frame against history
@fragment
fn accumulate_fragment_main(
  @builtin(position) fragment_position: vec4<f32>,
) -> AccumulateOutput {
  let pixel = vec2<i32>(fragment_position.xy);

  return AccumulateOutput(
    textureLoad(current_color, pixel, 0),
    textureLoad(current_emission, pixel, 0),
  );
}
