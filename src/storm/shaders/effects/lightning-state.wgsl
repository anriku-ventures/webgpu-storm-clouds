struct LightningState {
  atmosphere_flash: f32,
  cloud_flash: f32,
  leader_energy: f32,
  stroke_energy: f32,
  progress: f32,
  branch_energy: f32,
  channel_energy: f32,
  cycle: f32,
  event_index: f32,
};

fn lightning_pulse(time: f32, center: f32, width: f32) -> f32 {
  let delta = (time - center) / width;

  return exp(-delta * delta);
}

fn lightning_flash_envelope(time: f32, start: f32, attack: f32, decay: f32) -> f32 {
  let elapsed = time - start;

  if (elapsed < 0.0) {
    return 0.0;
  }

  let rise = smoothstep(0.0, attack, elapsed);
  let fall = exp(-max(elapsed - attack, 0.0) / decay);

  return rise * fall;
}

// One event per broad slot keeps the sequence deterministic while varying the quiet interval
fn lightning_event_time(time: f32, seed: f32) -> vec3<f32> {
  let slot_seconds = 12.0;
  let event_index = floor(time / slot_seconds);
  var event_offset = mix(0.4, 5.2, hash11(event_index * 19.19 + seed * 41.7 + 4.7));

  if (event_index < 0.5) {
    // Preserve the documented first-event/debug timeline at 1.35-2.64 seconds
    event_offset = 0.0;
  }

  return vec3<f32>(time - event_index * slot_seconds - event_offset, event_index, event_offset);
}

// One state keeps the atmosphere, cloud emission, leader, and visible strokes synchronized
fn lightning_state(time: f32, enabled: f32, seed: f32) -> LightningState {
  if (enabled < 0.5) {
    return LightningState(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }

  let event_time = lightning_event_time(time, seed);
  let cycle = event_time.x;
  let event_index = event_time.y;
  let preflash_a = lightning_pulse(cycle, 1.35, 0.1);
  let preflash_b = lightning_pulse(cycle, 1.72, 0.08);
  let preflash_c = lightning_pulse(cycle, 2.03, 0.085);
  let primary_stroke = 1.75 * lightning_flash_envelope(cycle, 2.305, 0.012, 0.052);
  let restrikes =
    lightning_flash_envelope(cycle, 2.405, 0.008, 0.032) +
    0.62 * lightning_flash_envelope(cycle, 2.49, 0.008, 0.027);
  let raw_stroke = primary_stroke + restrikes;

  // A dim residual channel bridges rapid restrikes without holding the full bolt on screen
  let residual_channel =
    0.32 * step(2.317, cycle) * (1.0 - smoothstep(2.54, 2.64, cycle));
  let leader_presence =
    step(2.255, cycle) * (1.0 - smoothstep(2.305, 2.385, cycle));
  let leader_progress = saturate((cycle - 2.255) / 0.05);

  // Quantized leader growth reads as stepped electrical propagation instead of a smooth wipe
  var progress = floor(leader_progress * 6.0) / 6.0;

  if (leader_progress > 0.985) {
    progress = 1.0;
  }

  let branch_survival = 1.0 - 0.94 * smoothstep(2.34, 2.45, cycle);
  let atmosphere_flash = saturate(
    0.14 * preflash_a +
    0.16 * preflash_b +
    0.15 * preflash_c +
    0.55 * primary_stroke +
    0.3 * restrikes
  );
  let cloud_flash =
    0.9 * preflash_a +
    1.1 * preflash_b +
    preflash_c +
    0.86 * raw_stroke;
  let leader_energy = 0.32 * leader_presence;
  let branch_energy = branch_survival * (
    0.24 * leader_presence +
    0.14 * primary_stroke +
    0.045 * restrikes
  );

  return LightningState(
    atmosphere_flash,
    cloud_flash,
    leader_energy,
    raw_stroke,
    progress,
    branch_energy,
    max(raw_stroke, residual_channel),
    cycle,
    event_index,
  );
}
