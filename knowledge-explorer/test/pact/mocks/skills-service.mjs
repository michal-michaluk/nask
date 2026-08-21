// Mock of lib/skills-service.ts: skills come from the fixture state, so the
// SDK DefaultResourceLoader (settings paths, package skills, .agents/skills)
// is never invoked.
let skillsData = null;

export function setSkills(data) {
  skillsData = data;
}

export async function loadSkillsWithInstallInfo(_cwd) {
  return skillsData;
}
