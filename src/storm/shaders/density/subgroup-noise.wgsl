enable subgroups;

// The first 27 lanes cover a 3 × 3 × 3 neighborhood with x varying fastest
const NEIGHBOR_LANES = 0x07ffffffu;

fn neighbor_offset(lane: u32) -> vec3<i32> {
  return vec3<i32>(i32(lane % 3u), i32((lane / 3u) % 3u), i32(lane / 9u));
}

// Every active lane takes the same fallback if any of the 27 shuffle sources is missing
@diagnostic(off, subgroup_uniformity)
fn gradient_corners(position: vec3<f32>, cell: vec3<i32>, salt: u32) -> array<vec3<f32>, 8> {
  let origin = subgroupBroadcastFirst(vec3<i32>(round(position))) - vec3<i32>(1);
  let tile = cell - origin;
  let covers_corners = subgroupAll(all(tile >= vec3<i32>(0)) && all(tile <= vec3<i32>(1)));
  let active_lanes = subgroupBallot(true).x;
  if (!covers_corners || (active_lanes & NEIGHBOR_LANES) != NEIGHBOR_LANES) {
    return local_gradient_corners(cell, salt);
  }

  let lane = subgroupExclusiveAdd(1u);
  let direction = gradient_direction(origin + neighbor_offset(lane), salt);
  let index = u32(dot(tile, vec3<i32>(1, 3, 9)));
  return array<vec3<f32>, 8>(
    subgroupShuffle(direction, index),
    subgroupShuffle(direction, index + 1u),
    subgroupShuffle(direction, index + 3u),
    subgroupShuffle(direction, index + 4u),
    subgroupShuffle(direction, index + 9u),
    subgroupShuffle(direction, index + 10u),
    subgroupShuffle(direction, index + 12u),
    subgroupShuffle(direction, index + 13u),
  );
}

// Voxels in the same cell can reuse all 27 feature points in the original search order
@diagnostic(off, subgroup_uniformity)
fn low_frequency_worley(position: vec3<f32>, salt: u32) -> f32 {
  let cell = vec3<i32>(floor(position));
  let same_cell = subgroupAll(all(cell == subgroupBroadcastFirst(cell)));
  let active_lanes = subgroupBallot(true).x;
  if (!same_cell || (active_lanes & NEIGHBOR_LANES) != NEIGHBOR_LANES) {
    return worley(position, salt);
  }

  let lane = subgroupExclusiveAdd(1u);
  let neighbor = neighbor_offset(lane) - vec3<i32>(1);
  let feature = vec3<f32>(neighbor) + hash_cell3(cell + neighbor, salt);
  let local = fract(position);
  var closest_squared = 20.0;
  for (var index = 0u; index < 27u; index += 1u) {
    let delta = subgroupShuffle(feature, index) - local;
    closest_squared = min(closest_squared, dot(delta, delta));
  }

  return saturate(sqrt(closest_squared) * 1.18);
}
