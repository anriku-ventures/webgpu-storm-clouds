@group(0) @binding(1) var base_store: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(2) var base_texture: texture_3d<f32>;
@group(0) @binding(3) var density_store: texture_storage_3d<DENSITY_STORAGE_FORMAT, write>;

// The first pass stores reusable shape fields so erosion does not repeat expensive noise
@compute @workgroup_size(4, 4, 4)
fn generate_base(
  @builtin(global_invocation_id) global_id: vec3<u32>,
  @builtin(local_invocation_index) lane: u32,
) {
  // All lanes share the seed-dependent lobe data, including lanes outside a partial edge group
  prepare_lobe_variations(lane);
  workgroupBarrier();

  let dimensions = textureDimensions(base_store);

  if (any(global_id >= dimensions)) {
    return;
  }

  let uvw = (vec3<f32>(global_id) + 0.5) / vec3<f32>(dimensions);
  let local_position = uvw * 2.0 - 1.0;
  let position = camera_aligned_position(local_position);
  let seed = generation.seed;
  let packed_fields = profile_build_base(
    position,
    seed * vec3<f32>(13.1, 7.7, 11.3),
  );

  textureStore(base_store, vec3<i32>(global_id), packed_fields);
}

fn load_base(coordinate: vec3<i32>, dimensions: vec3<u32>) -> vec4<f32> {
  let maximum = vec3<i32>(dimensions) - vec3<i32>(1);

  return textureLoad(base_texture, clamp(coordinate, vec3<i32>(0), maximum), 0);
}

// The second pass turns authored coverage and noise into ray-marchable optical density
@compute @workgroup_size(4, 4, 4)
fn synthesize_density(@builtin(global_invocation_id) global_id: vec3<u32>) {
  let dimensions = textureDimensions(density_store);

  if (any(global_id >= dimensions)) {
    return;
  }

  let coordinate = vec3<i32>(global_id);
  let center = load_base(coordinate, dimensions);
  let density = profile_synthesize_density(coordinate, dimensions, center);

  textureStore(density_store, coordinate, vec4<f32>(density, density, density, 1.0));
}
