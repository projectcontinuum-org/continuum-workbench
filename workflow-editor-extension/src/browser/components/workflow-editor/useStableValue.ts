import React from 'react';

/**
 * The previous value for as long as the new one is `equal` to it. Lets a value that is rebuilt on every render (an
 * index derived from the canvas nodes, say) keep one identity until its content really changes, so whatever is
 * memoised on it is not rebuilt on every drag tick.
 */
export function useStableValue<T>(value: T, equal: (previous: T, next: T) => boolean): T {
    const ref = React.useRef(value);
    if (!equal(ref.current, value)) {
        ref.current = value;
    }
    return ref.current;
}
