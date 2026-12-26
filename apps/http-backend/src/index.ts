import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { signToken } from "@repo/backend-common/auth"
import {CreateUserSchema,SigninSchema,CreateRoomSchema,firstIssue} from "@repo/common/types"
import {prismaClient} from "@repo/db/client"
import { parse } from "path";
import { Middleware } from "./middleware";
import cors from "cors";
import bcrypt from "bcrypt";
const app = express();

// CORS_ORIGIN limits which sites may call the API (comma-separated, e.g. the deployed
// frontend's address). Unset, any origin is allowed, which is fine locally.
const corsOrigins = process.env.CORS_ORIGIN?.split(",").map((o) => o.trim()).filter(Boolean);
app.use(cors(corsOrigins?.length ? { origin: corsOrigins } : undefined))
app.use(express.json());

// Express 4 doesn't catch errors from async handlers, and an uncaught one stops the server.
// This passes them to the error handler at the end of the file.
const safely = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
    (req, res, next) => { handler(req, res).catch(next); };

// Prisma's code for breaking a unique constraint, such as a taken email or room name.
const isDuplicate = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

app.post("/signup",safely(async(req,res)=>{
    const parsedData = CreateUserSchema.safeParse(req.body)
    if(!parsedData.success){
        res.status(400).json({
            message: firstIssue(parsedData.error)
        })
        return ;
    }
    const email  = parsedData.data.email;
    const password = parsedData.data.password;  
    const name = parsedData.data.name;
    try {
        const hashPassword = await bcrypt.hash(password,10);
        const user = await prismaClient.user.create({
            data:{
                email:email,
                password:hashPassword,
                name:name,
            }
        })
        res.json({
            userId : user.id
        })
    } catch (e) {
        if(!isDuplicate(e)) throw e;
        res.status(409).json({
            message:"An account with this email already exists"
        })
    }
}))

app.post("/signin",safely(async(req,res)=>{
    const parsedData = SigninSchema.safeParse(req.body);
    if(!parsedData.success){
        res.status(400).json({
            message: firstIssue(parsedData.error)
        })
        return ;
    }
    const email= parsedData.data.email 
    const password = parsedData.data.password;
    const user = await prismaClient.user.findFirst({
        where:{
            email:email,
        }
    })
    // The same answer for an unknown email and a wrong password, so the API doesn't
    // reveal which emails have accounts.
    const passwordMatches = user ? await bcrypt.compare(password, user.password) : false;
    if(!user || !passwordMatches){
        res.status(401).json({
            message:"Incorrect email or password"
        })
        return
    }

    const token = await signToken(user.id);
   res.json({   
       token 
   })
}))

app.post("/room",Middleware,safely(async(req,res)=>{
    const parsedData = CreateRoomSchema.safeParse(req.body); 
    if(!parsedData.success){
        res.status(400).json({
            message: firstIssue(parsedData.error)
        })
        return ;
    }
    try {
        //@ts-ignore
        const userId = req.userId;
        const room = await prismaClient.room.create({
            data:{
                slug:parsedData.data.name,
                admindId:userId
            }
        })
        res.json({
            roomId :room.id 
        })
    } catch (error) {
        if(!isDuplicate(error)) throw error;
        res.status(409).json({
            message:"A room with this name already exists"
        })
    }
}))
app.get("/chats/:roomId",async (req,res)=>{
    try {
        const roomId = Number(req.params.roomId);
        const messages  = await prismaClient.chat.findMany({
           where:{
            roomId:roomId,
           },
           orderBy:{
                id:"asc"  // Changed to ascending to maintain proper order
           },
           take:1000  // Increased limit to handle more messages
        })
        
        // Filter out invalid messages and add proper error handling
        const validMessages = messages.filter(msg => {
            try {
                if (!msg.message) return false;
                const parsed = JSON.parse(msg.message);
                return parsed && (parsed.type || parsed.shape); // Accept both old and new format
            } catch {
                return false; // Skip invalid JSON messages
            }
        });
        
        res.json({
            messages: validMessages
        })
    } catch (error) {
        console.error("Error fetching chats:", error);
        res.status(500).json({
            error: "Failed to fetch chat messages"
        });
    }
})
app.get("/room/:slug", safely(async (req, res) => {
    const slug = req.params.slug;
    const room = await prismaClient.room.findFirst({
        where: {
            slug
        }
    });

    res.json({
        roomId: room?.id
    })
}))
app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
});

// Requests Express itself refuses (such as malformed JSON) keep their 4xx status.
// Anything else is our problem: log the details and don't send them to the caller.
app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
        next(error);
        return;
    }
    const status = (error as { status?: number } | null)?.status;
    if (status && status >= 400 && status < 500) {
        res.status(status).json({ message: "Invalid request" });
        return;
    }
    console.error("Request failed:", error);
    res.status(500).json({ message: "Something went wrong. Please try again." });
});

// Hosting platforms set PORT; 3002 is the local default the frontend expects.
const PORT = Number(process.env.PORT) || 3002;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`HTTP API is listening on port ${PORT}`);
});

