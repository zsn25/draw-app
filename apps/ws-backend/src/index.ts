import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {WebSocketServer, WebSocket} from "ws";
import { verifyToken } from "@repo/backend-common/auth"
import {prismaClient} from "@repo/db/client"

// Hosting platforms set PORT; 8081 is the local default the frontend expects.
const PORT = Number(process.env.PORT) || 8081;

// Plain HTTP requests get a health check (for hosting platforms) or a hint to use WebSockets.
const server = createServer((req, res) => {
    if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
        return;
    }
    res.writeHead(426, { "Content-Type": "text/plain" });
    res.end("This is the DrawSync WebSocket server. Connect with a WebSocket client.");
});
const wss = new WebSocketServer({ server });

wss.on("error", (error) => {
    console.error("WebSocket server error:", error);
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`WebSocket server is listening on port ${PORT}`);
});

interface user {
    ws:WebSocket,
    rooms:string[],
    userId:string,
    userName?:string,
    isDrawing?:boolean,
    lastActivity?:number,
    // One cursor per connection, so the same person in two tabs has two
    cursorId:string,
    // The rooms it is showing in
    cursorRooms:Set<string>,
    accountName?:Promise<string>
}
const users : user[] = [];

// Track pending shape updates to prevent spam during dragging
const pendingShapeUpdates = new Map<string, NodeJS.Timeout>();

// Message types that change a room's board; the sender must have joined that room
const ROOM_WRITE_TYPES = new Set(["chat", "draw", "edit_shape", "erase", "user_activity"]);

// The ones that are saved, which must happen in the order they arrive
const BOARD_CHANGE_TYPES = new Set(["chat", "draw", "edit_shape", "erase"]);

/**
 * Tells a client its login was rejected, then disconnects it. Clients should rely on the
 * message: on the live site the close code was seen to get lost on the way (the client got
 * a 1006 about 20 seconds later). The cause isn't known, and the pause didn't prevent it.
 */
function rejectLogin(ws: WebSocket) {
    setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify({ type: "unauthorized", message: "Please sign in again" }));
        ws.close(1008, "Unauthorized");
    }, 500);
}

/** The name on the account, looked up once per connection. Clients can't choose it. */
function accountName(user: user): Promise<string> {
    user.accountName ??= prismaClient.user
        .findUnique({ where: { id: user.userId }, select: { name: true } })
        .then((found) => found?.name || "Someone")
        .catch((error) => {
            console.error("Error looking up a name for a cursor:", error);
            return "Someone";
        });
    return user.accountName;
}

/** Passes a cursor position on to everyone else in the room. It is never saved. */
function sendCursor(from: user, roomId: string, position: { name?: string; x: number | null; y: number | null }) {
    const message = JSON.stringify({ type: "cursor", roomId, cursorId: from.cursorId, ...position });
    users.forEach(u => {
        if (u !== from && u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
            u.ws.send(message);
        }
    });
}

function hideCursor(user: user, roomId: string) {
    if (user.cursorRooms.delete(roomId)) sendCursor(user, roomId, { x: null, y: null });
}

// The last change to each room's board that is being handled or waiting to be
const lastTurn = new Map<string, Promise<void>>();

/**
 * Waits until every earlier change to a room's board has been saved and sent on, so that nobody
 * ends up with an older version of a shape. Call the function it returns when done.
 */
async function takeTurn(roomId: string): Promise<() => void> {
    const previous = lastTurn.get(roomId);
    let endTurn!: () => void;
    const turn = new Promise<void>((resolve) => {
        endTurn = () => {
            if (lastTurn.get(roomId) === turn) lastTurn.delete(roomId);
            resolve();
        };
    });
    lastTurn.set(roomId, turn);
    await previous;
    return endTurn;
}

/** Forgets the position a shape was being dragged through, when something newer replaces it. */
function dropPendingUpdate(roomId: string, shapeId: unknown) {
    const key = `${roomId}-${shapeId || 'unknown'}`;
    clearTimeout(pendingShapeUpdates.get(key));
    pendingShapeUpdates.delete(key);
}

async function roomExists(roomId: unknown): Promise<boolean> {
    const id = Number(roomId);
    if (!Number.isInteger(id) || id <= 0) return false;
    const room = await prismaClient.room.findUnique({ where: { id }, select: { id: true } });
    return room !== null;
}

wss.on("connection",function connection(ws,request){
    console.log("New WebSocket connection attempt");

    const queryParams = new URLSearchParams((request.url ?? "").split('?')[1]);
    const token = queryParams.get('token');

    // Verify the token once. Messages that arrive while it is being checked
    // (the client sends join_room as soon as the socket opens) wait for it.
    const ready: Promise<user | null> = verifyToken(token).then((verifiedUserId) => {
        if (!verifiedUserId) {
            console.log("Invalid or missing token, closing connection");
            rejectLogin(ws);
            return null;
        }
        console.log("User authenticated:", verifiedUserId);
        const newUser: user = { userId: verifiedUserId, rooms: [], ws, cursorId: randomUUID(), cursorRooms: new Set() };
        users.push(newUser);
        return newUser;
    });

    ws.on("message", async (data) => {
        let endTurn: (() => void) | undefined;
        try {
            const user = await ready;
            if (!user) return;
            const userId = user.userId;

            const parsedData = JSON.parse(data as unknown as string);
            // Cursors arrive many times a second, so they aren't logged
            if (parsedData.type !== "cursor") {
                console.log("Received message:", parsedData.type, "from user:", userId);
            }

            // Room IDs arrive as strings or numbers; compare them as strings
            if (parsedData.roomId !== undefined) {
                parsedData.roomId = String(parsedData.roomId);
            }

            // A position on the board, or x: null when the pointer has left it
            if (parsedData.type === "cursor") {
                const { roomId, x, y } = parsedData;
                if (!user.rooms.includes(roomId)) return;
                if (x === null) {
                    hideCursor(user, roomId);
                    return;
                }
                if (!Number.isFinite(x) || !Number.isFinite(y)) return;
                user.cursorRooms.add(roomId);
                const name = await accountName(user);
                // They may have left while the name was looked up
                if (user.cursorRooms.has(roomId)) sendCursor(user, roomId, { name, x, y });
                return;
            }

            if (ROOM_WRITE_TYPES.has(parsedData.type) && !user.rooms.includes(parsedData.roomId)) {
                console.log(`Rejected ${parsedData.type} from ${userId}: not in room ${parsedData.roomId}`);
                ws.send(JSON.stringify({ type: "error", message: "Join the room before sending to it", roomId: parsedData.roomId }));
                return;
            }

            if (BOARD_CHANGE_TYPES.has(parsedData.type)) {
                endTurn = await takeTurn(parsedData.roomId);
            }

            if (parsedData.type === "join_room") {
                console.log("User joining room:", parsedData.roomId);

                if (!(await roomExists(parsedData.roomId))) {
                    ws.send(JSON.stringify({ type: "error", message: "Room not found", roomId: parsedData.roomId }));
                    return;
                }

                // Check if user is already in this room
                if (!user.rooms.includes(parsedData.roomId)) {
                    user.rooms.push(parsedData.roomId);
                }
                
                // Get only active users in this specific room
                const roomParticipants = users.filter(u => 
                    u.rooms.includes(parsedData.roomId) && 
                    u.ws.readyState === WebSocket.OPEN
                );
                const participantCount = roomParticipants.length;
                
                console.log(`Room ${parsedData.roomId} now has ${participantCount} active participants:`, 
                    roomParticipants.map(p => p.userId));
                
                // Broadcast updated participant count to all users in the room
                users.forEach(u => {
                    if (u.rooms.includes(parsedData.roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "participant_count_update",
                            roomId: parsedData.roomId,
                            count: participantCount,
                            participants: roomParticipants.map(p => p.userId)
                        }));
                    }
                });
            }
            
            if (parsedData.type === "get_participant_count") {
                const { roomId } = parsedData;
                const roomParticipants = users.filter(u => 
                    u.rooms.includes(roomId) && 
                    u.ws.readyState === WebSocket.OPEN
                );
                const participantCount = roomParticipants.length;
                
                console.log(`User ${userId} requested participant count for room ${roomId}: ${participantCount} active users`);
                
                ws.send(JSON.stringify({
                    type: "participant_count_update",
                    roomId: roomId,
                    count: participantCount,
                    participants: roomParticipants.map(p => p.userId)
                }));
            }
            
            if (parsedData.type === "user_activity") {
                const { roomId, activity, userName } = parsedData;
                
                // Update user info
                user.userName = userName;
                user.lastActivity = Date.now();
                
                // Try to get user name from database if not provided
                if (!userName || userName.startsWith('User ')) {
                    try {
                        const dbUser = await prismaClient.user.findUnique({
                            where: { id: user.userId },
                            select: { name: true }
                        });
                        if (dbUser?.name) {
                            user.userName = dbUser.name;
                        }
                    } catch (error) {
                        console.error('Error fetching user name from database:', error);
                    }
                }
                
                // Broadcast user activity to all users in the room
                users.forEach(u => {
                    if (u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "user_activity_update",
                            roomId: roomId,
                            userId: user.userId,
                            userName: user.userName || userName,
                            activity: activity,
                            timestamp: Date.now()
                        }));
                    }
                });
            }
          
            if (parsedData.type === "leave_room") {
                console.log("User leaving room:", parsedData.roomId);
                hideCursor(user, parsedData.roomId);
                user.rooms = user.rooms.filter(x => x !== parsedData.roomId);
                
                // Get only active users in this specific room
                const roomParticipants = users.filter(u => 
                    u.rooms.includes(parsedData.roomId) && 
                    u.ws.readyState === WebSocket.OPEN
                );
                const participantCount = roomParticipants.length;
                
                console.log(`Room ${parsedData.roomId} now has ${participantCount} active participants after user left`);
                
                // Broadcast updated participant count to all users in the room
                users.forEach(u => {
                    if (u.rooms.includes(parsedData.roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "participant_count_update",
                            roomId: parsedData.roomId,
                            count: participantCount,
                            participants: roomParticipants.map(p => p.userId)
                        }));
                    }
                });
            }
          
            if (parsedData.type === "chat") {
                const { roomId, message } = parsedData;
                console.log("Chat message in room:", roomId);
          
                await prismaClient.chat.create({
                    data: {
                        roomId: Number(roomId),
                        message,
                        userId
                    }
                });
          
                users.forEach(u => {
                    if (u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "chat",
                            message,
                            roomId
                        }));
                    }
                });
            }

            if (parsedData.type === "edit_shape") {
                const { roomId, shape, isDragging } = parsedData;
                console.log("Edit shape in room:", roomId, "isDragging:", isDragging);
              
                // If this is a dragging update, debounce it to prevent spam
                if (isDragging) {
                    const key = `${roomId}-${shape.id || 'unknown'}`;
                    
                    // Clear existing timeout
                    if (pendingShapeUpdates.has(key)) {
                        clearTimeout(pendingShapeUpdates.get(key)!);
                    }
                    
                    // Set new timeout to batch the update
                    const timeout = setTimeout(async () => {
                        const endTurn = await takeTurn(roomId);
                        try {
                            // Something newer may have been saved while this waited
                            if (pendingShapeUpdates.get(key) !== timeout) return;
                            // Only save to DB when dragging stops
                            await prismaClient.chat.create({
                                data: {
                                    roomId: Number(roomId),
                                    message: JSON.stringify({ 
                                        type: "shape_update",
                                        shape,
                                        timestamp: Date.now()
                                    }),
                                    userId
                                }
                            });
                            pendingShapeUpdates.delete(key);
                        } catch (error) {
                            console.error("Error saving shape update:", error);
                            pendingShapeUpdates.delete(key);
                        } finally {
                            endTurn();
                        }
                    }, 100); // 100ms debounce
                    
                    pendingShapeUpdates.set(key, timeout);
                } else {
                    // Immediate save for non-dragging edits
                    dropPendingUpdate(roomId, shape.id);
                    await prismaClient.chat.create({
                        data: {
                            roomId: Number(roomId),
                            message: JSON.stringify({ 
                                type: "shape_update",
                                shape,
                                timestamp: Date.now()
                            }),
                            userId
                        }
                    });
                }
              
                // Broadcast to all users in the room
                users.forEach(u => {
                    if (u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "edit_shape",
                            shape,
                            roomId,
                            isDragging
                        }));
                    }
                });
            }

            if (parsedData.type === "draw") {
                const { roomId, shape } = parsedData;
                console.log("Draw shape in room:", roomId);
                
                // Update user's drawing status
                user.isDrawing = true;
                user.lastActivity = Date.now();
              
                await prismaClient.chat.create({
                    data: {
                        roomId: Number(roomId),
                        message: JSON.stringify({ 
                            type: "shape_create",
                            shape,
                            timestamp: Date.now()
                        }),
                        userId
                    }
                });
              
                // Try to get user name from database if not already set
                if (!user.userName || user.userName.startsWith('User ')) {
                    try {
                        const dbUser = await prismaClient.user.findUnique({
                            where: { id: user.userId },
                            select: { name: true }
                        });
                        if (dbUser?.name) {
                            user.userName = dbUser.name;
                        }
                    } catch (error) {
                        console.error('Error fetching user name from database:', error);
                    }
                }
                
                // Broadcast drawing activity to all users in the room
                users.forEach(u => {
                    if (u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "draw",
                            shape,
                            roomId,
                            drawingUser: {
                                userId: user.userId,
                                userName: user.userName || `User ${user.userId.slice(0, 8)}`
                            }
                        }));
                    }
                });
                
                // Clear drawing status after a short delay
                setTimeout(() => {
                    if (user) {
                        user.isDrawing = false;
                    }
                }, 2000);
            }

            if (parsedData.type === "erase") {
                const { roomId, shapeId } = parsedData;
                console.log("Erase shape in room:", roomId, "shapeId:", shapeId);
                dropPendingUpdate(roomId, shapeId);
              
                await prismaClient.chat.create({
                    data: {
                        roomId: Number(roomId),
                        message: JSON.stringify({ 
                            type: "shape_delete",
                            action: "erase", 
                            shapeId,
                            timestamp: Date.now()
                        }),
                        userId
                    }
                });
              
                users.forEach(u => {
                    if (u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "erase",
                            shapeId,
                            roomId
                        }));
                    }
                });
            }
        } catch (error) {
            console.error("Error processing message:", error);
        } finally {
            endTurn?.();
        }
    });
      
    ws.on("close", async () => {
        const user = await ready;
        if (!user) return;
        const userId = user.userId;
        console.log("WebSocket connection closed for user:", userId);
        [...user.cursorRooms].forEach(roomId => hideCursor(user, roomId));
        if (users.includes(user)) {
            console.log(`User ${userId} was in rooms:`, user.rooms);
            
            // Broadcast participant count updates for all rooms the user was in
            user.rooms.forEach(roomId => {
                const roomParticipants = users.filter(u => 
                    u.ws !== ws && 
                    u.rooms.includes(roomId) && 
                    u.ws.readyState === WebSocket.OPEN
                );
                const participantCount = roomParticipants.length;
                
                console.log(`Room ${roomId} now has ${participantCount} active participants after disconnect`);
                
                users.forEach(u => {
                    if (u.ws !== ws && u.rooms.includes(roomId) && u.ws.readyState === WebSocket.OPEN) {
                        u.ws.send(JSON.stringify({
                            type: "participant_count_update",
                            roomId: roomId,
                            count: participantCount,
                            participants: roomParticipants.map(p => p.userId)
                        }));
                    }
                });
            });
            
            // Remove user from the array
            const index = users.findIndex(u => u.ws === ws);
            if (index !== -1) {
                users.splice(index, 1);
                console.log(`Removed user ${userId} from users array. Total users: ${users.length}`);
            }
        }
    });
      
    ws.on("error", (error) => {
        console.error("WebSocket error:", error);
    });
})