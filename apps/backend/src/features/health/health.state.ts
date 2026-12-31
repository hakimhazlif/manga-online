/** Set once by the graceful shutdown, so `/ready` fails before the server closes. */
let shuttingDown = false

export const isShuttingDown = () => shuttingDown

/** `false` is only for the tests. */
export const setShuttingDown = (value = true) => {
  shuttingDown = value
}
