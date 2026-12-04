import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';
import { checkWrite } from '@/lib/writeGuard';

const { appId, token, functionsVersion, appBaseUrl } = appParams;

//Create a client with authentication required
const client = createClient({
  appId,
  token,
  functionsVersion,
  serverUrl: '',
  requiresAuth: false,
  appBaseUrl
});

// Operaciones de escritura y el permiso que exigen en el módulo activo.
const WRITE_METHODS = {
  create: 'edit', bulkCreate: 'edit', update: 'edit', bulkUpdate: 'edit', updateMany: 'edit',
  delete: 'delete', deleteMany: 'delete',
};

const guardEntity = (handler) => new Proxy(handler, {
  get(target, prop) {
    const value = Reflect.get(target, prop);
    if (typeof value !== 'function') return value;
    const action = WRITE_METHODS[prop];
    if (!action) return value.bind(target);
    return (...args) => {
      const err = checkWrite(action);
      if (err) return Promise.reject(err);
      return value.apply(target, args);
    };
  },
});

const guardedEntities = new Proxy(client.entities, {
  get(target, name) {
    const handler = Reflect.get(target, name);
    return handler && typeof handler === 'object' ? guardEntity(handler) : handler;
  },
});

export const base44 = new Proxy(client, {
  get(target, prop) {
    if (prop === 'entities') return guardedEntities;
    return Reflect.get(target, prop);
  },
});