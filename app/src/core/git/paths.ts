// Path helpers that behave like Python's os.path, which the change lists were designed around.

/** The folder part of a path, "" for a bare name ("app.py" -> "", where Node's dirname gives "."). */
export function folderOf(path: string): string {
  const head = path.slice(0, path.lastIndexOf("/") + 1);
  return head && !/^\/+$/.test(head) ? head.replace(/\/+$/, "") : head;
}

/** The last part of a path ("" when it ends with a slash). */
export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
