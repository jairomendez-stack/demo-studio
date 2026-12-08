# Demo Studio guide

User guide and spec reference. Sections are added as features land.

## Config

`demo-studio init` writes `.demo-studio/config.yaml` (commented) and two example specs; it never overwrites.
Every key except `version` is optional; `templates/config.yaml` shows them all with their defaults.

- **Where things live**: `install_dir`, `runs_dir`, `work_dir`. On the Niobium cluster the install and runs
  default to `/share/basingse/scratch/$USER/demo-studio/` (every node sees them) and scratch to
  `/opt/$USER/demo-studio`. Nothing is written to `/tmp`.
- **Environment gate**: `environment.kind` is `testing`, `staging` or `other`. `other` is refused (exit 3)
  unless `user_permission_granted: true`, which you set only with the environment owner's permission.
  Web pages outside `web.allowed_urls` (default: `web.base_url` and below) are refused too.
- **Heavy stages**: `executor: auto | local | slurm` and the `slurm:` envelope; `cpu:` limits local runs.
- **Secrets** never go in the config: name environment variables in `terminal.secret_env`, or give a command
  (`web.login.command`) that prints a one-time login link.
