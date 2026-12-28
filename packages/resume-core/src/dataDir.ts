import {
  constants as fsConstants,
  existsSync,
  mkdirSync,
  promises as fs,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

const CONFIG_FILE = "config.json";
const DATA_SUBDIRECTORIES = ["resumes", "backups", "exports"] as const;

export const resolveConfigDir = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  if (platform === "win32") {
    const appData = env.APPDATA || join(homedir(), "AppData", "Roaming");
    return join(appData, "MagicResume");
  }
  if (platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "MagicResume");
  }
  const configRoot = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(configRoot, "magic-resume");
};

export const getConfigFilePath = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => join(resolveConfigDir(env, platform), CONFIG_FILE);

export const getDefaultDataDir = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => join(resolveConfigDir(env, platform), "data");

export interface AppConfigFile {
  dataDir?: string;
  [key: string]: unknown;
}

export const readAppConfig = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): AppConfigFile => {
  const filePath = getConfigFilePath(env, platform);
  if (!existsSync(filePath)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("config root must be an object");
    }
    return parsed as AppConfigFile;
  } catch (error) {
    throw new Error(
      `Unable to read Magic Resume config at ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
};

export const readDataDirPreference = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  const configured = readAppConfig(env, platform).dataDir;
  if (typeof configured !== "string" || !configured.trim()) return undefined;
  if (!isAbsolute(configured.trim())) return undefined;
  return resolve(configured.trim());
};

/**
 * Persists the desktop data directory preference in a fixed bootstrap config
 * beside the default data directory. Pass null to restore the default.
 */
export const writeDataDirPreference = (
  dataDir: string | null,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  const config = readAppConfig(env, platform);
  if (dataDir === null) {
    delete config.dataDir;
  } else {
    const normalized = dataDir.trim();
    if (!normalized || !isAbsolute(normalized)) {
      throw new Error("The resume data directory must be an absolute path.");
    }
    config.dataDir = resolve(normalized);
  }

  const configDir = resolveConfigDir(env, platform);
  mkdirSync(configDir, { recursive: true });
  const filePath = join(configDir, CONFIG_FILE);
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    renameSync(tempPath, filePath);
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Best effort cleanup.
    }
    throw error;
  }
  return config;
};

export const resolveDataDir = (
  override?: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  const explicit = override || env.MAGIC_RESUME_DATA_DIR;
  if (explicit && explicit.trim()) return resolve(explicit.trim());
  return getDefaultDataDir(env, platform);
};

/**
 * Desktop-only resolver. The standalone MCP server and other tools use
 * resolveDataDir and never read the desktop app's saved UI preference.
 */
export const resolveDesktopDataDir = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  if (env.MAGIC_RESUME_DATA_DIR?.trim()) {
    return resolve(env.MAGIC_RESUME_DATA_DIR.trim());
  }
  return readDataDirPreference(env, platform) ?? getDefaultDataDir(env, platform);
};

const normalizedPath = (value: string, platform: NodeJS.Platform) => {
  const resolved = resolve(value);
  return platform === "win32" ? resolved.toLowerCase() : resolved;
};

export const isSamePath = (
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform
) => normalizedPath(a, platform) === normalizedPath(b, platform);

export const isPathWithin = (
  candidate: string,
  parent: string,
  platform: NodeJS.Platform = process.platform
) => {
  const relativePath = relative(normalizedPath(parent, platform), normalizedPath(candidate, platform));
  return (
    relativePath === "" ||
    (!relativePath.startsWith("..") && !isAbsolute(relativePath))
  );
};

export const hasResumeData = (dataDir: string) => {
  const resumesDir = join(resolve(dataDir), "resumes");
  if (!existsSync(resumesDir)) return false;
  try {
    const entries = readdirSync(resumesDir);
    return entries.some((entry) => entry.endsWith(".json") && !entry.startsWith("."));
  } catch {
    return false;
  }
};

const listFilesRecursive = async (root: string, current = root): Promise<string[]> => {
  if (!existsSync(current)) return [];
  const entries = await fs.readdir(current, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const absolute = join(current, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(root, absolute)));
    } else if (entry.isFile()) {
      files.push(relative(root, absolute));
    }
  }
  return files;
};

/**
 * Moves the active repository contents into a new directory after copying and
 * verifying every file. Throws when the target already has resumes so callers
 * can explicitly offer to switch to the existing target without merging data.
 */
export const migrateRepositoryData = async (sourceDir: string, targetDir: string) => {
  const source = resolve(sourceDir);
  const target = resolve(targetDir);
  if (isSamePath(source, target)) {
    throw new Error("The new data directory is the same as the current directory.");
  }
  if (isPathWithin(target, source) || isPathWithin(source, target)) {
    throw new Error("The new data directory cannot be inside the current directory (or vice versa).");
  }
  if (hasResumeData(target)) {
    const error = new Error("The target directory already contains resumes.");
    (error as NodeJS.ErrnoException).code = "TARGET_HAS_DATA";
    throw error;
  }

  for (const subdirectory of DATA_SUBDIRECTORIES) {
    await fs.mkdir(join(target, subdirectory), { recursive: true });
  }

  let copied = 0;
  const copiedTargetFiles: string[] = [];
  try {
    for (const subdirectory of DATA_SUBDIRECTORIES) {
      const sourceRoot = join(source, subdirectory);
      const targetRoot = join(target, subdirectory);
      for (const relativeFile of await listFilesRecursive(sourceRoot)) {
        const sourceFile = join(sourceRoot, relativeFile);
        const targetFile = join(targetRoot, relativeFile);
        await fs.mkdir(dirname(targetFile), { recursive: true });
        try {
          await fs.copyFile(
            sourceFile,
            targetFile,
            fsConstants.COPYFILE_EXCL
          );
          copiedTargetFiles.push(targetFile);
          copied += 1;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          // Never overwrite pre-existing target files. Resume JSON was checked
          // above, so existing backup/export files are simply preserved.
        }
      }
    }

    // Verify that every current resume reached the target before removing the
    // source copies. A failure here leaves the original repository untouched.
    for (const relativeFile of await listFilesRecursive(join(source, "resumes"))) {
      const targetFile = join(target, "resumes", relativeFile);
      if (!existsSync(targetFile)) {
        throw new Error(`Migration verification failed for ${relativeFile}.`);
      }
      const [sourceStats, targetStats] = await Promise.all([
        fs.stat(join(source, "resumes", relativeFile)),
        fs.stat(targetFile)
      ]);
      if (sourceStats.size !== targetStats.size) {
        throw new Error(`Migration verification failed for ${relativeFile}.`);
      }
    }
  } catch (error) {
    // The target had no resumes before this operation. Remove only files
    // created by this failed attempt so a retry cannot pick up a partial copy.
    for (const targetFile of copiedTargetFiles.reverse()) {
      await fs.rm(targetFile, { force: true }).catch(() => undefined);
    }
    throw error;
  }

  for (const subdirectory of DATA_SUBDIRECTORIES) {
    await fs.rm(join(source, subdirectory), { recursive: true, force: true });
  }
  return { sourceDir: source, targetDir: target, copied };
};
