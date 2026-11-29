import type { LinearClient, LinearClientOptions, LinearError } from '@linear/sdk'
import { CUSTOM_ENABLE_LINEAR_SDK } from '../../../shared/custom-build/custom-feature-profile'
import { recoverLinearQuery } from './linear-request-recovery'

// Keep a structural loader type without import-type expressions or eager SDK initialization.
export type LinearSdkModule = {
  LinearClient: new (options: LinearClientOptions) => LinearClient
  AuthenticationLinearError: new (...args: never[]) => Error
  parseLinearError: (error: unknown) => Error
  LinearError: new (...args: never[]) => LinearError
}

export function loadLinearSdk(): LinearSdkModule {
  if (!CUSTOM_ENABLE_LINEAR_SDK) {
    throw new Error('Linear integration is disabled in this custom build.')
  }
  throw new Error('Linear SDK loader is not bundled in this custom build.')
}

// reauthorize: a login whose token Linear refused gets one new Authorization value, or null.
export type LinearClientCreateOptions = LinearClientOptions & {
  reauthorize?: () => Promise<string | null>
}

function isAuthFailure(error: unknown): boolean {
  const sdk = loadLinearSdk()
  return sdk.parseLinearError(error) instanceof sdk.AuthenticationLinearError
}

export function createLinearClient({
  reauthorize,
  ...options
}: LinearClientCreateOptions): LinearClient {
  const client = new (loadLinearSdk().LinearClient)(options)
  const requestOptions = client.options
  // A token that expired (say, while the Mac slept) is refreshed and the call tried once more.
  const withLogin = <T>(run: () => Promise<T>) =>
    reauthorize
      ? async (): Promise<T> => {
          try {
            return await run()
          } catch (error) {
            const authorization = isAuthFailure(error) ? await reauthorize() : null
            if (authorization === null) {
              throw error
            }
            client.client.setHeader('Authorization', authorization)
            return await run()
          }
        }
      : run
  const request = client.client.request.bind(client.client)
  const rawRequest = client.client.rawRequest.bind(client.client)
  client.client.request = <Data, Variables extends Record<string, unknown>>(
    query: string,
    variables?: Variables,
    headers?: RequestInit['headers']
  ): Promise<Data> =>
    recoverLinearQuery(
      query,
      withLogin(() => request<Data, Variables>(query, variables, headers)),
      requestOptions
    )
  client.client.rawRequest = <Data, Variables extends Record<string, unknown>>(
    query: string,
    variables?: Variables,
    headers?: RequestInit['headers']
  ) =>
    recoverLinearQuery(
      query,
      withLogin(() => rawRequest<Data, Variables>(query, variables, headers)),
      requestOptions
    )
  return client
}
