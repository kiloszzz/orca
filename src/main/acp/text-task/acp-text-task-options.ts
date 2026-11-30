import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type {
  InitializeResponse,
  SessionConfigOption,
  SessionModelState
} from '../generated/acp-protocol.generated'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'

export async function applyAcpTextTaskModelOptions(input: {
  spec: AcpLaunchSpec
  server: Pick<AcpStructuredConnection, 'setConfigOption' | 'setModel'>
  initialized: InitializeResponse
  sessionResponse: {
    configOptions?: SessionConfigOption[] | null
    models?: SessionModelState | null
  }
  model?: string
  effort?: string
  signal: AbortSignal
}): Promise<void> {
  const rawModel = input.model?.trim()
  const rawEffort = input.effort?.trim()
  if (!rawModel && !rawEffort) {
    return
  }
  const options = new AcpStructuredOptions(input.spec.dialect)
  options.adoptInitialize(input.initialized)
  options.adoptSession(input.sessionResponse, 'new')
  const listed = options.read().models
  const normalized =
    rawModel && rawModel !== 'default'
      ? (input.spec.dialect.listedSelection?.(
          { model: rawModel, ...(rawEffort ? { effort: rawEffort } : {}) },
          listed
        ) ?? { model: rawModel, effort: rawEffort })
      : { model: undefined, effort: rawEffort }
  const modelId = normalized.model?.trim()
  if (modelId && (listed.length === 0 || listed.some((entry) => entry.id === modelId))) {
    const write = options.write('model', modelId)
    if (write?.method === 'config') {
      const updated = await waitForPromiseWithSignal(
        input.server.setConfigOption(write.configId, write.value),
        input.signal
      )
      options.adoptConfigOptions(updated.configOptions)
    } else if (write?.method === 'model') {
      await waitForPromiseWithSignal(input.server.setModel(write.modelId), input.signal)
      options.adoptModel(write.modelId)
    }
  }
  const effort = normalized.effort?.trim()
  if (effort && options.offersEffort(effort)) {
    const write = options.write('effort', effort)
    if (write?.method === 'config') {
      const updated = await waitForPromiseWithSignal(
        input.server.setConfigOption(write.configId, write.value),
        input.signal
      )
      options.adoptConfigOptions(updated.configOptions)
    }
  }
}
