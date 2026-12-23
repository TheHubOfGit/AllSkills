//! Answers requests from standard input, one JSON array per line, for comparison with the TypeScript version.
use allskills::core::commands;
use serde_json::Value;
use std::io::BufRead;

fn main() {
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let request: Vec<Value> = serde_json::from_str(&line).expect("a JSON array");
        let channel = request[0].as_str().expect("a channel");
        println!("{}", commands::reply(channel, commands::run(channel, &request[1..])));
    }
}
