import { execa } from 'execa';
import semver from 'semver';
import { interruptSignal, throwIfInterrupted } from './interrupt.js';
import { logger } from './logger.js';

interface Release {
  version: string;
  engines?: { node?: string };
  peerDependencies?: Record<string, string>;
  deprecated?: string;
  time?: Record<string, string>;
}

const REGISTRY_TIMEOUT = 20_000;
const MINIMUM_AGE = 7 * 24 * 60 * 60 * 1000;
const READ_FIELDS = ['version', 'engines', 'peerDependencies', 'deprecated', '--json'];
const FALLBACK_RANGES: Record<string, string> = { typescript: '~6.0.3' };
const TYPESCRIPT_SIGNAL = 'typescript-eslint';
const SHARED_HOSTS = ['typescript', 'eslint'];
const SAME_MAJOR_AS: Record<string, string> = { '@eslint/js': 'eslint' };

async function readReleases(spec: string, extraFields: string[] = []): Promise<Release[]> {
  const { stdout } = await execa('npm', ['view', spec, ...extraFields, ...READ_FIELDS], {
    cancelSignal: interruptSignal,
    timeout: REGISTRY_TIMEOUT,
  });
  const parsed = JSON.parse(stdout) as Release | Release[];
  return Array.isArray(parsed) ? parsed : [parsed];
}

function runsOnThisNode({ engines }: Release): boolean {
  return !engines?.node || semver.satisfies(process.versions.node, engines.node);
}

function isUsable(release: Release, ranges: string[]): boolean {
  return (
    !release.deprecated &&
    semver.prerelease(release.version) === null &&
    runsOnThisNode(release) &&
    ranges.every((range) => semver.satisfies(release.version, range))
  );
}

function isSettled(version: string, publishTimes: Record<string, string> = {}): boolean {
  const publishedAt = publishTimes[version];
  return !publishedAt || Date.now() - Date.parse(publishedAt) >= MINIMUM_AGE;
}

async function findRelease(name: string, ranges: string[]): Promise<Release> {
  const [latest] = await readReleases(`${name}@latest`, ['time']);
  const latestFits = isUsable(latest, ranges);
  if (latestFits && isSettled(latest.version, latest.time)) {
    return latest;
  }

  const usable = (await readReleases(`${name}@*`))
    .filter((release) => isUsable(release, ranges))
    .sort((a, b) => semver.rcompare(a.version, b.version));

  const settled = usable.find(({ version }) => isSettled(version, latest.time));
  if (settled) {
    return settled;
  }

  if (usable.length === 0) {
    throw new Error(`No release of ${name} fits ${ranges.join(' and ')} on this Node.js version`);
  }

  return usable[0];
}

function toInstallSpec(name: string, { version }: Release): string {
  return `${name}@${name === 'typescript' ? '~' : '^'}${version}`;
}

async function resolveReleases(names: string[]): Promise<Map<string, Release>> {
  const hosts = SHARED_HOSTS.filter((name) => names.includes(name));
  const followers = names.filter((name) => SAME_MAJOR_AS[name]);
  const others = names.filter((name) => !hosts.includes(name) && !followers.includes(name));
  const signals = hosts.includes('typescript') ? [TYPESCRIPT_SIGNAL] : [];
  const releases = new Map<string, Release>();

  await Promise.all(
    [...new Set([...others, ...signals])].map(async (name) => {
      releases.set(name, await findRelease(name, []));
    })
  );

  const plugins = [...releases.values()];
  await Promise.all(
    hosts.map(async (host) => {
      const ranges = plugins.flatMap(({ peerDependencies }) => peerDependencies?.[host] ?? []);
      releases.set(host, await findRelease(host, ranges));
    })
  );

  await Promise.all(
    followers.map(async (name) => {
      const host = releases.get(SAME_MAJOR_AS[name]);
      const ranges = host ? [`^${semver.major(host.version)}`] : [];
      releases.set(name, await findRelease(name, ranges));
    })
  );

  return releases;
}

export async function resolveInstallSpecs(names: string[]): Promise<string[]> {
  if (names.length === 0) {
    return [];
  }

  try {
    const releases = await resolveReleases(names);
    return names.map((name) => {
      const release = releases.get(name);
      return release ? toInstallSpec(name, release) : name;
    });
  } catch (error) {
    throwIfInterrupted();
    logger.debug(`Could not read versions from the registry: ${error}`);
    return names.map((name) => (FALLBACK_RANGES[name] ? `${name}@${FALLBACK_RANGES[name]}` : name));
  }
}
