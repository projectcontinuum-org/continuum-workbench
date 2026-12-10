import PQueue from 'p-queue';
import type { TaskQueue } from '../../common/DefinitionLookupQueue';

/**
 * The `p-queue` behind the definition lookups: runs at most `concurrency` tasks at once, higher priority first.
 *
 * `p-queue` is an ES module and this extension compiles to CommonJS, so the import compiles to
 * `__importDefault(require('p-queue'))`; Theia's own bundle loads the package the same way (`@theia/output`), so
 * webpack turns it into the class. It is imported only here, which keeps the pure `common` code (and its specs) free
 * of an ES-module dependency.
 */
export default class PQueueTaskQueue implements TaskQueue {
    private readonly queue: PQueue;

    constructor(concurrency: number) {
        this.queue = new PQueue({ concurrency });
    }

    add(task: () => Promise<void>, priority: number): void {
        // A task never rejects (see TaskQueue); the catch only keeps an unexpected one from becoming an unhandled rejection.
        this.queue.add(task, { priority }).catch((error: unknown) => console.error('A node definition lookup task failed', error));
    }

    /** Drops the tasks that have not started. `p-queue` leaves their promises pending, which is harmless: nothing awaits them. */
    clear(): void {
        this.queue.clear();
    }
}
