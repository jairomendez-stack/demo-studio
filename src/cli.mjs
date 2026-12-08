// Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc.
//
// The contents of this file and all related materials provided herein (the "Product")
// may not be used except pursuant to a separate written agreement signed by a duly
// authorized officer of Niobium Microsystems, Inc. (a "License Agreement").
//
// Without limiting the foregoing, you may not, at any time or for any reason,
// directly or indirectly, in whole or in part: (i) copy, modify, or create
// derivative works of the Product; (ii) rent, lease, lend, sell, sublicense,
// assign, distribute, publish, transfer, or otherwise make available the Product;
// (iii) reverse engineer, disassemble, decompile, decode, or adapt the Product;
// or (iv) remove any proprietary notices from the Product.

/**
 * The demo-studio CLI program (design §5.2).
 *
 * Each feature module exports `register(program)` to add its subcommands; this module wires them and
 * maps errors to the exit codes of design §5.2: 0 ok, 1 failure, 2 usage, 3 environment gate refused.
 */
import { Command, CommanderError } from "commander";
import { readFileSync } from "node:fs";

const PKG = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** An error the CLI reports as one line, with its exit code (1 failure, 2 usage, 3 gate refused). */
export class CliError extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}

/** Modules that add subcommands, in help order. Each exports `register(program)`. */
const MODULES = ["./config.mjs", "./spec/load.mjs", "./tts/index.mjs", "./doctor.mjs", "./setup.mjs", "./job.mjs", "./run.mjs", "./clean.mjs"];

/** Build the commander program with every registered subcommand. */
export async function buildProgram() {
  const program = new Command("demo-studio")
    .description(PKG.description)
    .version(PKG.version, "-V, --version")
    .exitOverride()
    .showHelpAfterError();
  for (const m of MODULES) (await import(m)).register(program);
  return program;
}

/** Run the CLI on argv and return the exit code. */
export async function main(argv) {
  try {
    await (await buildProgram()).parseAsync(argv);
    return 0;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode === 0 ? 0 : 2;
    if (e instanceof CliError) { console.error(`demo-studio: ${e.message}`); return e.code; }
    console.error(`demo-studio: ${e.stack ?? e}`);
    return 1;
  }
}
