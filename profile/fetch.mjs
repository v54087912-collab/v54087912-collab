import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'data');
const outPath = path.join(outDir, 'github.json');

const QUERY = `
query($login: String!) {
  user(login: $login) {
    name
    login
    followers {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  let longest = { length: 0, start: null, end: null };
  let run = { length: 0, start: null, end: null };

  for (const d of days) {
    if (d.contributionCount > 0) {
      if (run.length === 0) run.start = d.date;
      run.length += 1;
      run.end = d.date;
      if (run.length > longest.length) {
        longest = { ...run };
      }
    } else {
      run = { length: 0, start: null, end: null };
    }
  }

  let current = { length: 0, start: null, end: null };
  // Allow today to be 0 if user hasn't committed yet today, checking from yesterday backwards
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  while (idx >= 0 && days[idx].contributionCount > 0) {
    if (current.length === 0) current.end = days[idx].date;
    current.start = days[idx].date;
    current.length += 1;
    idx -= 1;
  }

  return { current, longest };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.log('No GITHUB_TOKEN provided. Skipping fetch; render will use sample data.');
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const login = config.username;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards-fetcher',
    },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${login}" not found.`);
  }

  const cc = user.contributionsCollection;
  const weeks = cc.contributionCalendar.weeks;
  const days = weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(days);

  let totalStars = 0;
  const langMap = new Map();

  for (const repo of user.repositories.nodes) {
    totalStars += repo.stargazerCount;
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      const prev = langMap.get(name) || { name, color: edge.node.color || '#E1141A', size: 0 };
      prev.size += edge.size;
      langMap.set(name, prev);
    }
  }

  const languages = [...langMap.values()].sort((a, b) => b.size - a.size);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    followers: user.followers.totalCount,
    stats: {
      commits: cc.totalCommitContributions,
      prs: cc.totalPullRequestContributions,
      issues: cc.totalIssueContributions,
      stars: totalStars,
      repos: user.repositories.totalCount,
    },
    calendar: {
      totalContributions: cc.contributionCalendar.totalContributions,
      weeks,
      streaks,
    },
    languages,
  };

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(payload, null, 2));
  console.log(`Saved GitHub data for ${login} to ${path.relative(rootDir, outPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
