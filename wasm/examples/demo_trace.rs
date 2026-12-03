//! Native trace of the demo slide's scenarios, without the browser.
//!
//! `cargo run --release --example demo_trace --manifest-path wasm/Cargo.toml [-- hall]`
//!
//! Without arguments: click 3 (current control), then click 4 (velocity
//! steps and a load step on the back-EMF observer). `hall` runs click 2
//! (the same velocity steps on Halls). Environment overrides for
//! experiments: `J` (rotor inertia, kg·m²), `KP`, `KI`, `ACC` (velocity
//! PI and ramp, el rad/s²) and `WN` (commutation tracker ωn, rad/s).
//! The schedule mirrors `COMMAND_TIMES` and friends in MotorLab.vue.

use core::f32::consts::{PI, TAU};

use oxifoc_core::foc::velocity::VelocityLoopConfig;
use oxifoc_sim::sim::{AngleSource, FOC_HZ, Sim, flipsky_5065};

const TIMES: [f32; 5] = [0.0, 0.35, 1.5, 2.6, 3.5];
const RPM: [f32; 4] = [700.0, 1700.0, 1700.0, 700.0];
const LOAD: [f32; 4] = [0.0, 0.0, 0.2, 0.0];
const IQ: [f32; 4] = [2.0, 5.0, -4.0, 2.0];
const CURRENT_LOAD: f32 = 0.05;
const PRINT_EVERY_S: f32 = 0.05;

fn env(name: &str) -> Option<f32> {
    std::env::var(name).ok()?.parse().ok()
}

fn make_sim() -> Sim {
    let mut params = flipsky_5065();
    if let Some(j) = env("J") {
        params.j = j;
    }
    let mut sim = Sim::new(params, AngleSource::Hall);
    if env("KP").is_some() || env("KI").is_some() || env("ACC").is_some() {
        let defaults = VelocityLoopConfig::default();
        sim.set_velocity_config(VelocityLoopConfig {
            kp: env("KP").unwrap_or(defaults.kp),
            ki: env("KI").unwrap_or(defaults.ki),
            accel_limit: env("ACC").unwrap_or(defaults.accel_limit),
            ..defaults
        });
    }
    if let Some(omega_n) = env("WN") {
        sim.set_phase_tracker(omega_n);
    }
    sim
}

fn run(sim: &mut Sim, seconds: f32) {
    for _ in 0..(seconds * FOC_HZ as f32).round() as u32 {
        sim.step();
    }
}

/// Commutation angle minus the true rotor angle, in degrees.
fn angle_error_deg(sim: &Sim) -> f32 {
    let s = sim.sample();
    let mut d = (s.est_angle - s.elec_angle) % TAU;
    if d > PI {
        d -= TAU;
    } else if d < -PI {
        d += TAU;
    }
    d.to_degrees()
}

fn velocity_scenario(sim: &mut Sim, label: &str) {
    println!("--- {label}");
    let mut t = 0.0;
    for k in 0..RPM.len() {
        sim.set_load(LOAD[k]);
        sim.set_target_rpm(RPM[k]);
        while t < TIMES[k + 1] - 1e-4 {
            run(sim, PRINT_EVERY_S);
            t += PRINT_EVERY_S;
            let s = sim.sample();
            println!(
                "t={t:4.2} tgt={:5.0} rpm={:6.0} iq={:6.2} id={:6.2} err={:6.1}",
                RPM[k],
                s.rpm,
                s.iq,
                s.id,
                angle_error_deg(sim)
            );
        }
    }
}

fn main() {
    let mut sim = make_sim();
    sim.set_target_rpm(700.0);
    run(&mut sim, 3.0);
    if std::env::args().nth(1).as_deref() == Some("hall") {
        velocity_scenario(&mut sim, "click 2: velocity on Halls");
        return;
    }
    for k in 0..IQ.len() {
        sim.set_load(CURRENT_LOAD);
        sim.set_target_iq(IQ[k]);
        run(&mut sim, TIMES[k + 1] - TIMES[k]);
    }
    println!("after click 3: rpm={:.0}", sim.sample().rpm);
    sim.set_source(AngleSource::Sensorless);
    velocity_scenario(&mut sim, "click 4: velocity on observer");
}
