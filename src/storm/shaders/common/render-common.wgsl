const PI: f32 = 3.14159265359;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
};

// One oversized triangle avoids a diagonal seam and needs no vertex buffer
@vertex
fn vertex_main(@builtin(vertex_index) vertex_index: u32) -> VertexOutput {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  var output: VertexOutput;
  output.position = vec4<f32>(positions[vertex_index], 0.0, 1.0);

  return output;
}

fn saturate(value: f32) -> f32 {
  return clamp(value, 0.0, 1.0);
}

fn hash12(value: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(value.x, value.y, value.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);

  return fract((p3.x + p3.y) * p3.z);
}

fn hash11(value: f32) -> f32 {
  var p3 = fract(vec3<f32>(value) * 0.1031);
  p3 += dot(p3, p3.yzx + 19.19);

  return fract((p3.x + p3.y) * p3.z);
}

fn hash31(value: f32) -> vec3<f32> {
  var p3 = fract(vec3<f32>(value) * vec3<f32>(0.1031, 0.103, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);

  return fract((p3.xxy + p3.yzz) * p3.zyx);
}
