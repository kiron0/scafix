import { lstatSync } from 'fs';
import { isAbsolute, join } from 'path';
import validatePackageName from 'validate-npm-package-name';
import { logger } from './logger.js';

const INVALID_PATH_CHARS = /[<>:"/\\|?*&%^!`$;]/;
const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);
const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:[\\/]/;
const UNC_PATH = /^(?:\\\\|\/\/)/;

function hasTrailingDotOrSpace(value: string): boolean {
  return /[. ]$/.test(value);
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && codePoint < 32;
  });
}

function isWindowsReservedSegment(segment: string): boolean {
  const basename = segment.split('.')[0]?.toUpperCase() ?? '';
  return WINDOWS_RESERVED_NAMES.has(basename);
}

function validatePathSegment(
  segment: string,
  subject: 'Project name' | 'Directory path segment'
): string | null {
  if (!segment) {
    return `${subject} cannot be empty`;
  }

  if (INVALID_PATH_CHARS.test(segment)) {
    return `${subject} contains invalid characters`;
  }

  if (hasControlCharacters(segment)) {
    return `${subject} contains invalid characters`;
  }

  if (/^[-~]/.test(segment)) {
    return `${subject} cannot start with "${segment[0]}"`;
  }

  if (hasTrailingDotOrSpace(segment)) {
    return `${subject} cannot end with a dot or space`;
  }

  if (isWindowsReservedSegment(segment)) {
    return `${subject} is a reserved Windows name`;
  }

  return null;
}

function isValidNpmPackageName(name: string): boolean {
  return validatePackageName(name).validForNewPackages;
}

function normalizePackageNameCandidate(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/[._-]+$/, '');
}

export function validateProjectName(name: string): boolean {
  if (!name || name.trim().length === 0) {
    logger.error('Project name cannot be empty');
    return false;
  }

  if (name !== name.trim()) {
    logger.error('Project name cannot have leading or trailing whitespace');
    return false;
  }

  const validationError = validatePathSegment(name, 'Project name');
  if (validationError) {
    logger.error(validationError);
    return false;
  }

  return true;
}

export function validateNpmPackageName(name: string): boolean {
  const trimmedName = name.trim();

  if (!trimmedName) {
    logger.error('Package name cannot be empty');
    return false;
  }

  if (name !== trimmedName) {
    logger.error('Package name cannot have leading or trailing whitespace');
    return false;
  }

  if (trimmedName !== trimmedName.toLowerCase()) {
    logger.error('Package name must be lowercase');
    return false;
  }

  const validationResult = validatePackageName(trimmedName);
  if (!validationResult.validForNewPackages) {
    const issues = [...(validationResult.errors ?? []), ...(validationResult.warnings ?? [])];
    logger.error(issues[0] ?? 'Package name is not valid for a new npm package');
    if (issues.length > 1) {
      logger.debug(`Package name validation details: ${issues.join('; ')}`);
    }
    return false;
  }

  return true;
}

export function getDefaultDirectoryName(projectName: string): string {
  const trimmedName = projectName.trim();
  if (trimmedName.startsWith('@') && trimmedName.includes('/')) {
    const segments = trimmedName.split('/');
    return segments[segments.length - 1] || trimmedName;
  }

  return trimmedName;
}

export function getPreferredPackageJsonName(projectName: string, directory: string): string {
  const directoryLeaf =
    directory
      .split(/[\\/]+/)
      .filter((segment) => segment.length > 0)
      .pop() ?? directory;

  const candidates = [
    projectName.trim(),
    normalizePackageNameCandidate(projectName),
    directoryLeaf.trim(),
    normalizePackageNameCandidate(directoryLeaf),
  ];

  for (const candidate of candidates) {
    if (candidate && isValidNpmPackageName(candidate)) {
      return candidate;
    }
  }

  return normalizePackageNameCandidate(directoryLeaf) || 'app';
}

export function pathExists(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function validateDirectory(directory: string): {
  valid: boolean;
  exists: boolean;
  path: string;
  reason?: string;
} {
  const fullPath = join(process.cwd(), directory);

  if (isAbsolute(directory) || WINDOWS_ABSOLUTE_PATH.test(directory) || UNC_PATH.test(directory)) {
    return {
      valid: false,
      exists: false,
      path: fullPath,
      reason: 'Directory must be a relative path inside the current working directory',
    };
  }

  const segments = directory.split(/[\\/]+/).filter((segment) => segment.length > 0);

  for (const segment of segments) {
    const reason = validatePathSegment(segment, 'Directory path segment');
    if (reason) {
      return {
        valid: false,
        exists: false,
        path: fullPath,
        reason,
      };
    }
  }

  const exists = pathExists(fullPath);

  return {
    valid: true,
    exists,
    path: fullPath,
  };
}
