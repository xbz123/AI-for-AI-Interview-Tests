import * as fs from 'node:fs';

/**
 * Open `file` read-only only if it is a regular file and not a link.
 *
 * O_NOFOLLOW does not exist on Windows (fs.constants.O_NOFOLLOW is undefined),
 * so a final-component symlink or junction would be followed silently. The
 * check is therefore: lstat (rejects links, junctions and non-files), open
 * (still with O_NOFOLLOW where the platform has it), then fstat and require the
 * same device and inode/file ID as the lstat, so a swap between the two calls
 * is rejected. An inode of 0 means no usable identity and is rejected too.
 *
 * Errors from lstat/open (ENOENT, EACCES, ...) propagate unchanged; any other
 * rejection throws `reject()`. On success the caller owns the descriptor and
 * must close it.
 */
export function openRegularFile(file: string, reject: () => Error): { fd: number; size: number } {
    const before = fs.lstatSync(file, { bigint: true });
    if (before.isSymbolicLink() || !before.isFile() || before.ino === 0n) throw reject();
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(file, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
    try {
        const after = fs.fstatSync(fd, { bigint: true });
        if (!after.isFile() || after.dev !== before.dev || after.ino !== before.ino) throw reject();
        return { fd, size: Number(after.size) };
    } catch (error) {
        fs.closeSync(fd);
        throw error;
    }
}
