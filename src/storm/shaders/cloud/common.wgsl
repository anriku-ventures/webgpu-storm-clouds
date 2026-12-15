// This layout is grouped into vec4 slots by packCloudUniforms
struct CloudUniforms {
  resolution: vec2<f32>,
  time: f32,
  seed: f32,
  camera_position: vec3<f32>,
  fov: f32,
  camera_right: vec3<f32>,
  exposure: f32,
  camera_up: vec3<f32>,
  density_scale: f32,
  camera_forward: vec3<f32>,
  lightning_mode: f32,
  sun_direction: vec3<f32>,
  sun_strength: f32,
  coordinate_warp: f32,
  wind_strength: f32,
  ray_jitter: f32,
  jitter_frame: f32,
  scene_offset: vec3<f32>,
  motion_scale: f32,
  scene_scale: vec3<f32>,
  yaw: f32,
  opacity: f32,
  aerial_perspective: f32,
  shape_variant: f32,
  shape_shear: f32,
  debug_mode: f32,
  debug_scale: f32,
  lightning_seed: f32,
  sun_break_shade: f32,
  sun_break_center: vec3<f32>,
  sun_break_falloff: f32,
  sun_break_sun: f32,
  sun_break_fill: f32,
  sun_break_warmth: f32,
  sun_break_surround: f32,
};

struct DensityBounds {
  lower_from_end: vec3<u32>,
  upper: vec3<u32>,
};

@group(0) @binding(0) var<uniform> cloud_uniforms: CloudUniforms;
@group(0) @binding(1) var density_texture: texture_3d<f32>;
@group(0) @binding(2) var density_sampler: sampler;
@group(0) @binding(3) var<uniform> density_bounds: DensityBounds;

// Camera-ray samples trade startup-independent detail against fragment cost
override PRIMARY_STEPS: i32 = 160;

// Shadow-ray samples provide enough self-shadowing without a second volume target
override LIGHT_STEPS: i32 = 16;

override CLOUD_DEBUG_ACTIVE: bool = false;

// AABB_SCALE and profile scales must match the CPU projection and scissor constants
const AABB_SCALE: vec3<f32> = vec3<f32>(0.8, 0.55, 1.0);
const DATA_ASPECT: vec3<f32> = vec3<f32>(1.25, 1.8181, 1.0);
const SIGMA_T: f32 = 2.6;
const SIGMA_S: vec3<f32> = SIGMA_T * vec3<f32>(0.91, 0.94, 0.97);

// Generated volumes store density across the full unorm range
const STORED_DENSITY_SCALE: f32 = 0.235;

struct RayResult {
  radiance: vec3<f32>,
  emission: vec3<f32>, // Radiance per unit of lightning flash, kept apart so a flash never smears through history
  transmittance: f32,
  integrated_density: f32,
  light_visibility: f32,
  light_visibility_weight: f32,
  ambient_radiance: vec3<f32>,
  direct_radiance: vec3<f32>,
};

struct LightResult {
  radiance: f32,
  visibility: f32,
};

struct EffectResult {
  radiance: vec3<f32>, // Intensity- and coverage-weighted linear HDR radiance

  alpha: f32, // Geometric and optical coverage used only for source-over alpha
};

struct CloudSampleContext {
  offset: vec3<f32>,
  rotation_sine: f32,
  bounds: vec3<f32>,
  rotation_cosine: f32,
  scale: vec3<f32>,
  seed: f32,
  sampling_motion: vec3<f32>,
  time: f32,
  emission: f32,
};

fn lightning_layer_all() -> bool {
  return cloud_uniforms.lightning_mode >= 0.5 && cloud_uniforms.lightning_mode < 1.5;
}

fn lightning_layer_main() -> bool {
  return cloud_uniforms.lightning_mode >= 1.5 && cloud_uniforms.lightning_mode < 2.5;
}

fn lightning_layer_branches() -> bool {
  return cloud_uniforms.lightning_mode >= 2.5 && cloud_uniforms.lightning_mode < 3.5;
}

fn lightning_layer_emission() -> bool {
  return cloud_uniforms.lightning_mode >= 3.5 && cloud_uniforms.lightning_mode < 4.5;
}

fn lightning_layer_visibility() -> bool {
  return cloud_uniforms.lightning_mode >= 4.5;
}

fn scene_offset() -> vec3<f32> {
  // CPU scissor envelopes conservatively include these exact drift amplitudes
  let phase = cloud_uniforms.time * 0.15 + cloud_uniforms.seed * 5.7;
  let horizontal =
    cloud_uniforms.wind_strength * sin(phase) * 0.03 * cloud_uniforms.motion_scale;
  let vertical =
    cloud_uniforms.wind_strength * sin(phase * 0.73 + 1.9) * 0.008 * cloud_uniforms.motion_scale;

  return cloud_uniforms.scene_offset +
    cloud_uniforms.camera_right * horizontal +
    cloud_uniforms.camera_up * vertical;
}

fn volume_scale() -> vec3<f32> {
  return profile_volume_scale() * cloud_uniforms.scene_scale;
}

fn cloud_sample_context() -> CloudSampleContext {
  let seed = cloud_uniforms.seed;
  let time = cloud_uniforms.time;
  let angle = (seed - 0.5) * 0.13 + cloud_uniforms.yaw;
  let scale = volume_scale();
  let bounds = AABB_SCALE * scale;

  // Cache invariant transforms once per fragment instead of rebuilding them for every march sample
  return CloudSampleContext(
    scene_offset(),
    sin(angle),
    bounds,
    cos(angle),
    scale,
    seed,
    cloud_uniforms.wind_strength * cloud_uniforms.motion_scale * vec3<f32>(
      sin(time * 0.11 + seed * 7.1) * 0.017,
      sin(time * 0.07 + seed * 3.7 + 1.4) * 0.005,
      cos(time * 0.09 + seed * 5.3 + 0.6) * 0.014,
    ),
    time,
    profile_emission_energy(),
  );
}

// Every cloud entry point traces the same camera ray through a fragment
fn view_direction(fragment_position: vec4<f32>) -> vec3<f32> {
  var screen = fragment_position.xy / cloud_uniforms.resolution * 2.0 - 1.0;
  screen.y = -screen.y;
  let aspect = cloud_uniforms.resolution.x / cloud_uniforms.resolution.y;
  let tangent = tan(0.5 * cloud_uniforms.fov);

  return normalize(
    cloud_uniforms.camera_forward +
    cloud_uniforms.camera_right * screen.x * tangent * aspect +
    cloud_uniforms.camera_up * screen.y * tangent
  );
}
