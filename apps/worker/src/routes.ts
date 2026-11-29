import { Api, MachineApi, RequireWholeInstallation } from '@nook/contract';
import { SchemaAST } from 'effect';
import {
  HttpApi,
  type HttpApiEndpoint,
  type HttpApiGroup,
} from 'effect/http-api';

export type Route = { readonly method: string; readonly path: string };

export const contractValidatesParams = {
  maxParamLength: Number.POSITIVE_INFINITY,
};

function endpoints<Id extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<Id, Groups>,
) {
  const found: HttpApiEndpoint.Top[] = [];
  HttpApi.reflect(api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => found.push(endpoint),
  });
  return found;
}
const route = ({ method, path }: Route): Route => ({
  method,
  path,
});
// The contract requires an Authorization header exactly where a Nook token
// authenticates the machine.
function requiresToken(endpoint: HttpApiEndpoint.Top) {
  const ast = endpoint.headers?.ast;
  return (
    ast !== undefined &&
    SchemaAST.isObjects(ast) &&
    ast.propertySignatures.some(({ name }) => name === 'authorization')
  );
}

function requiresWholeInstallation(endpoint: HttpApiEndpoint.Top) {
  return endpoint.middlewares.has(RequireWholeInstallation);
}

export const ownerRoutes = endpoints(Api).map(route);
export const wholeInstallationRoutes = endpoints(Api)
  .filter(requiresWholeInstallation)
  .map(route);
const machineEndpoints = endpoints(MachineApi);
export const machineRoutes = machineEndpoints.map(route);
export const tokenRoutes = machineEndpoints.filter(requiresToken).map(route);
export const secretValueRoutes = [
  route(Api.groups.vault.endpoints.reveal),
  route(MachineApi.groups.machine.endpoints.values),
];
export const fileRoutes = [
  route(Api.groups.memories.endpoints.downloadFile),
  route(MachineApi.groups.machine.endpoints.attachFile),
  route(MachineApi.groups.machine.endpoints.downloadFile),
];

// Compares the raw pathname segment by segment, so a parameter is one
// non-empty encoded segment. HEAD reaches GET routes, as in the router.
export function matches(
  routes: readonly Route[],
  method: string,
  path: string,
) {
  const actual = path.split('/');
  return routes.some((candidate) => {
    const expected = candidate.path.split('/');
    return (
      (candidate.method === method ||
        (candidate.method === 'GET' && method === 'HEAD')) &&
      expected.length === actual.length &&
      expected.every((segment, index) =>
        segment.startsWith(':')
          ? actual[index] !== ''
          : segment === actual[index],
      )
    );
  });
}
