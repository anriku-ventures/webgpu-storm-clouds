fn gradient_corners(position: vec3<f32>, cell: vec3<i32>, salt: u32) -> array<vec3<f32>, 8> {
  return local_gradient_corners(cell, salt);
}

fn low_frequency_worley(position: vec3<f32>, salt: u32) -> f32 {
  return worley(position, salt);
}
