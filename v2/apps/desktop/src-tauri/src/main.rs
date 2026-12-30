#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    jobseeker_lib::mark_process_entry();
    jobseeker_lib::run()
}
