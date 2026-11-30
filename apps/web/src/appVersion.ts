// The running build, baked in by vite.config.ts: the release version, the commit and where it is deployed.

export type AppEnv = "production" | "dev" | "local";

export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? "0.0.0";
export const BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? "dev";
export const APP_ENV: AppEnv = (import.meta.env.VITE_APP_ENV as AppEnv | undefined) ?? "local";

/** "v0.1.0 (a4bac82)", with the environment added off the live site: "v0.1.0 (a4bac82) · dev". */
export function versionLabel(version = APP_VERSION, build = BUILD_ID, env: AppEnv = APP_ENV): string {
  return `v${version} (${build})${env === "production" ? "" : ` · ${env}`}`;
}
