const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const INSTALLATION = /^\d{1,20}$/;
const BRANCH = /^autopost\/[a-z0-9][a-z0-9-]{0,48}$/;

export function validRepoName(value: string): boolean {
  return NAME.test(value) && !value.includes("..");
}

export function validInstallationId(value: string): boolean {
  return INSTALLATION.test(value);
}

export function validFixBranch(value: string): boolean {
  return BRANCH.test(value);
}

export function assertGithubTarget(owner: string, repo: string): string | null {
  if (!validRepoName(owner) || !validRepoName(repo)) {
    return "The repository owner or name is not valid.";
  }
  return null;
}
