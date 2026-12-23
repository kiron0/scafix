import type { ExpressCustomizations } from '../prompts/customizations.js';
import { getInstallCommand, getRunCommand } from '../utils/package-manager.js';
import type { PackageManager } from '../utils/package-manager.js';
import type { ProjectFiles } from './shared/templates.js';
import { createEslintConfig, createPrettierFiles, toJson } from './shared/templates.js';

interface Resource {
  name: string;
  path: string;
  store: string;
  controller: string;
  service?: string;
  router: string;
}

interface Pattern {
  router: string;
  mountPath: string;
  resource?: Resource;
}

const PATTERNS: Record<ExpressCustomizations['pattern'], Pattern> = {
  mvc: {
    router: 'routes/index',
    mountPath: '/api',
    resource: {
      name: 'example',
      path: '/example',
      store: 'models/example',
      controller: 'controllers/example',
      router: 'routes/example',
    },
  },
  rest: {
    router: 'routes/api',
    mountPath: '/api/v1',
    resource: {
      name: 'user',
      path: '/users',
      store: 'services/user',
      controller: 'controllers/user',
      router: 'routes/users',
    },
  },
  layered: {
    router: 'presentation/routes',
    mountPath: '/api',
    resource: {
      name: 'product',
      path: '/products',
      store: 'data/product',
      service: 'business/product',
      controller: 'presentation/controllers/product',
      router: 'presentation/product.routes',
    },
  },
  simple: { router: 'routes/index', mountPath: '/' },
};

function importPath(from: string, to: string): string {
  const depth = from.split('/').length - 1;
  return `${depth === 0 ? './' : '../'.repeat(depth)}${to}.js`;
}

function createSourceFiles(options: ExpressCustomizations): ProjectFiles {
  const ts = options.typescript;
  const ext = ts ? 'ts' : 'js';
  const type = (annotation: string): string => (ts ? annotation : '');
  const { router, mountPath, resource } = PATTERNS[options.pattern];
  const files: ProjectFiles = {};
  const add = (path: string, content: string): void => {
    files[`src/${path}.${ext}`] = content;
  };

  if (options.dotenv) {
    add(
      'env',
      `import { config } from 'dotenv';

config({ quiet: true });
`
    );
  }

  add(
    'index',
    `${options.dotenv ? "import './env.js';\n" : ''}import app from './app.js';

const port = Number(process.env.PORT) || 3000;

const server = app.listen(port, (error) => {
  if (error) throw error;
  console.log(\`Server running at http://localhost:\${port}\`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
`
  );

  add(
    'app',
    `${options.cors ? "import cors from 'cors';\n" : ''}import express from 'express';
${options.helmet ? "import helmet from 'helmet';\n" : ''}import { errorHandler, notFound } from './middleware/errors.js';
import routes from './${router}.js';

const app = express();

app.disable('x-powered-by');
${options.helmet ? 'app.use(helmet());\n' : ''}${options.cors ? 'app.use(cors());\n' : ''}app.use(express.json());

app.use('${mountPath}', routes);
app.use(notFound);
app.use(errorHandler);

export default app;
`
  );

  add(
    'middleware/errors',
    `${ts ? "import type { ErrorRequestHandler, RequestHandler } from 'express';\n\n" : ''}export const notFound${type(': RequestHandler')} = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

export const errorHandler${type(': ErrorRequestHandler')} = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : error.message });
};
`
  );

  if (!resource) {
    add(
      router,
      `import { Router } from 'express';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ message: 'Hello from Express!' });
});

router.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

export default router;
`
    );
    return files;
  }

  const { name, path, store, controller, service } = resource;
  const variable = `${name}Router`;
  const source = service ?? store;

  add(
    router,
    `import { Router } from 'express';
import ${variable} from '${importPath(router, resource.router)}';

const router = Router();

router.use('${path}', ${variable});

export default router;
`
  );

  add(
    resource.router,
    `import { Router } from 'express';
import * as ${name}Controller from '${importPath(resource.router, controller)}';

const router = Router();

router.get('/', ${name}Controller.getAll);
router.get('/:id', ${name}Controller.getById);
router.post('/', ${name}Controller.create);
router.put('/:id', ${name}Controller.update);
router.delete('/:id', ${name}Controller.remove);

export default router;
`
  );

  const request = type(': Request<{ id: string }>');
  const response = type(': Response');
  add(
    controller,
    `${ts ? "import type { Request, Response } from 'express';\n" : ''}import * as ${name}s from '${importPath(controller, source)}';

export const getAll = async (_req${type(': Request')}, res${response}) => {
  res.json(await ${name}s.findAll());
};

export const getById = async (req${request}, res${response}) => {
  const ${name} = await ${name}s.findById(req.params.id);
  if (!${name}) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(${name});
};

export const create = async (req${type(': Request')}, res${response}) => {
  res.status(201).json(await ${name}s.create(req.body));
};

export const update = async (req${request}, res${response}) => {
  const ${name} = await ${name}s.update(req.params.id, req.body);
  if (!${name}) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(${name});
};

export const remove = async (req${request}, res${response}) => {
  if (!(await ${name}s.remove(req.params.id))) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.status(204).end();
};
`
  );

  const data = type(': NewItem');
  const id = type(': string');
  if (service) {
    add(
      service,
      `import * as ${name}Store from '${importPath(service, store)}';
${ts ? `import type { NewItem } from '${importPath(service, store)}';\n` : ''}
export const findAll = async () => ${name}Store.findAll();

export const findById = async (id${id}) => ${name}Store.findById(id);

export const create = async (data${data}) => ${name}Store.create(data);

export const update = async (id${id}, data${data}) => ${name}Store.update(id, data);

export const remove = async (id${id}) => ${name}Store.remove(id);
`
    );
  }

  add(
    store,
    `import { randomUUID } from 'node:crypto';

${ts ? 'export type NewItem = Record<string, unknown>;\nexport type Item = NewItem & { id: string };\n\n' : ''}const items = new Map${type('<string, Item>')}();

export const findAll = async () => [...items.values()];

export const findById = async (id${id}) => items.get(id);

export const create = async (data${data}) => {
  const item = { ...data, id: randomUUID() };
  items.set(item.id, item);
  return item;
};

export const update = async (id${id}, data${data}) => {
  const current = items.get(id);
  if (!current) return undefined;

  const item = { ...current, ...data, id };
  items.set(id, item);
  return item;
};

export const remove = async (id${id}) => items.delete(id);
`
  );

  return files;
}

function createReadme(
  projectName: string,
  packageManager: PackageManager,
  options: ExpressCustomizations
): string {
  const { mountPath, resource } = PATTERNS[options.pattern];
  const url = `http://localhost:3000${resource ? `${mountPath}${resource.path}` : '/'}`;

  return `# ${projectName}

An Express API.

\`\`\`bash
${getInstallCommand(packageManager)}
${options.dotenv ? 'cp .env.example .env\n' : ''}${getRunCommand(packageManager, 'dev')}
\`\`\`

Then open <${url}>.

## Scripts

| Command | What it does |
| --- | --- |
| \`${getRunCommand(packageManager, 'dev')}\` | Starts the server and restarts it when a file changes |
${options.typescript ? `| \`${getRunCommand(packageManager, 'build')}\` | Compiles TypeScript into \`dist\` |\n` : ''}| \`${getRunCommand(packageManager, 'start')}\` | Runs the server${options.typescript ? ' from `dist`' : ''} |
${options.eslint ? `| \`${getRunCommand(packageManager, 'lint')}\` | Checks the code |\n` : ''}${options.prettier ? `| \`${getRunCommand(packageManager, 'format')}\` | Formats the code |\n` : ''}${
    resource
      ? '\nThe example keeps its data in memory, so it is gone after a restart. Replace that file with your database.\n'
      : ''
  }`;
}

export function createExpressFiles(
  projectName: string,
  packageManager: PackageManager,
  options: ExpressCustomizations
): ProjectFiles {
  const { typescript } = options;

  return {
    'package.json': toJson({
      name: projectName,
      version: '0.0.1',
      private: true,
      type: 'module',
      main: typescript ? 'dist/index.js' : 'src/index.js',
      scripts: {
        dev: typescript ? 'tsx watch src/index.ts' : 'node --watch src/index.js',
        build: typescript ? 'tsc' : 'echo "No build step needed"',
        start: typescript ? 'node dist/index.js' : 'node src/index.js',
        ...(typescript ? { typecheck: 'tsc --noEmit' } : {}),
        ...(options.eslint ? { lint: 'eslint .' } : {}),
        ...(options.prettier
          ? { format: 'prettier --write .', 'format:check': 'prettier --check .' }
          : {}),
      },
    }),
    ...(typescript
      ? {
          'tsconfig.json': toJson({
            compilerOptions: {
              target: 'ES2022',
              module: 'NodeNext',
              moduleResolution: 'NodeNext',
              types: ['node'],
              rootDir: './src',
              outDir: './dist',
              strict: true,
              skipLibCheck: true,
              forceConsistentCasingInFileNames: true,
            },
            include: ['src'],
          }),
        }
      : {}),
    ...(options.eslint ? { 'eslint.config.js': createEslintConfig(typescript) } : {}),
    ...(options.prettier ? createPrettierFiles() : {}),
    ...(options.dotenv ? { '.env.example': 'PORT=3000\n' } : {}),
    '.gitignore': 'node_modules\ndist\n.env\n.env.*\n!.env.example\n*.log\n.DS_Store\n',
    'README.md': createReadme(projectName, packageManager, options),
    ...createSourceFiles(options),
  };
}
