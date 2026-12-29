/**
 * A room's saved history has a row for every change: each shape drawn, each move, each letter
 * typed. A board only needs the result, so this keeps one row per shape, with the shape as it
 * is now, in the order they were first drawn. Rows must be oldest first.
 */
export function currentShapes<Row extends { message: string }>(rows: Row[]): Row[] {
    const current = new Map<string, Row>();
    const erased = new Set<string>();
    let others = 0;

    for (const row of rows) {
        let change;
        try {
            change = JSON.parse(row.message);
        } catch {
            continue;
        }
        if (!change || !(change.type || change.shape)) continue;

        const id = change.type === "shape_delete" ? change.shapeId : change.shape?.id;
        const save = () => current.set(id, {
            ...row,
            message: JSON.stringify({ type: "shape_create", shape: change.shape, timestamp: change.timestamp }),
        });
        if (change.type === "shape_create" && id) {
            erased.delete(id);
            if (!current.has(id)) save();
        } else if (change.type === "shape_update" && id) {
            // Someone can still be moving a shape when another person erases it.
            if (!erased.has(id)) save();
        } else if (change.type === "shape_delete" && id) {
            current.delete(id);
            erased.add(id);
        } else {
            // Anything else, such as messages in an older format, is passed on as it is.
            current.set(`other ${others++}`, row);
        }
    }
    return [...current.values()];
}
