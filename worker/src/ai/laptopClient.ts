import type { LaptopJob, LaptopReply } from '../laptop'

/** One laptop, so one Durable Object. */
const stub = (ns: DurableObjectNamespace) => ns.get(ns.idFromName('laptop'))

export const connectLaptop = (ns: DurableObjectNamespace, req: Request) => stub(ns).fetch(new Request('https://laptop/connect', req))

export async function askLaptop(ns: DurableObjectNamespace, job: LaptopJob): Promise<LaptopReply> {
  try {
    const res = await stub(ns).fetch('https://laptop/ask', { method: 'POST', body: JSON.stringify(job) })
    return await res.json<LaptopReply>()
  } catch (e) {
    return { ok: false, kind: 'error', error: e instanceof Error ? e.message : String(e) }
  }
}

export async function laptopOnline(ns: DurableObjectNamespace): Promise<boolean> {
  try {
    return (await (await stub(ns).fetch('https://laptop/status')).json<{ online: boolean }>()).online
  } catch {
    return false
  }
}
