// The two triples have the same layout as the cloud shader's uniform bounds
struct AtomicDensityBounds {
  lower_x_from_end: atomic<u32>,
  lower_y_from_end: atomic<u32>,
  lower_z_from_end: atomic<u32>,
  @align(16) upper_x: atomic<u32>,
  upper_y: atomic<u32>,
  upper_z: atomic<u32>,
};

@group(0) @binding(0) var density: texture_3d<f32>;
@group(0) @binding(1) var<storage, read_write> bounds: AtomicDensityBounds;
var<workgroup> occupied: atomic<u32>;

// Each group tests an eight-texel cube and merges its bounds once if it contains any density
@compute @workgroup_size(4, 4, 4)
fn measure_density_bounds(
  @builtin(workgroup_id) group: vec3<u32>,
  @builtin(local_invocation_index) lane: u32,
) {
  let dimensions = textureDimensions(density);
  let lower = group * 8u;
  let upper = min(lower + 8u, dimensions);

  for (var index = lane; index < 512u; index += 64u) {
    let coordinate = lower + vec3<u32>(index % 8u, (index / 8u) % 8u, index / 64u);
    if (all(coordinate < dimensions) && textureLoad(density, coordinate, 0).r > 0.0) {
      atomicStore(&occupied, 1u);
      break;
    }
  }

  workgroupBarrier();
  if (lane == 0u && atomicLoad(&occupied) != 0u) {
    // Measuring minima from the far edge lets all six maxima start at zero
    atomicMax(&bounds.lower_x_from_end, dimensions.x - lower.x);
    atomicMax(&bounds.lower_y_from_end, dimensions.y - lower.y);
    atomicMax(&bounds.lower_z_from_end, dimensions.z - lower.z);
    atomicMax(&bounds.upper_x, upper.x);
    atomicMax(&bounds.upper_y, upper.y);
    atomicMax(&bounds.upper_z, upper.z);
  }
}
