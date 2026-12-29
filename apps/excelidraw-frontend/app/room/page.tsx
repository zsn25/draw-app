"use client"
import React, { useState } from 'react';
import { AI_ENABLED, getBackendUrl, getCanvasPath } from '@/config';
import  {useRouter}from 'next/navigation';
import { PenLine, Brain, Sparkles } from 'lucide-react';
import axios from 'axios';
import { SignOutButton } from '@/component/SignOutButton';

function Home() {
        const Router = useRouter();
    const [name, setName] = useState('');
    const [userName, setUserName] = useState('');
    const [slug,setSlug] = useState('');
    const [joinError, setJoinError] = useState('');

  const  createRoom =  async () => {
    try {
        const token = localStorage.getItem("authToken");
        if (!token) {
          alert("You are not authenticated. Please sign in.");
          return;
        }
        const res = await axios.post(
          `${getBackendUrl()}/room`,
          { name: name }, 
          {
            headers: {
              Authorization: `Bearer ${token}`, // Fix: Add "Bearer " prefix
              "Content-Type": "application/json",
            },
          }
        );
        const roomId = res.data.roomId; 
        console.log(res.data.room);
        alert(`Room created successfully! Room ID: ${roomId}`);
        
        // Store user name in localStorage
        if (userName.trim()) {
          localStorage.setItem('userName', userName.trim());
        }
        
        Router.push(getCanvasPath(roomId));
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : "Something went wrong";
        alert(`Error: ${errorMessage}`);
      }
    };
    

  const joinRoom = async (e:React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

        setJoinError('');
        const wanted = slug.trim();
        if (!wanted) {
            setJoinError("Enter the room's name or number");
            return;
        }
    try{
        const res  = await axios.get(`${getBackendUrl()}/room/${encodeURIComponent(wanted)}`);
        // Boards open by number. People see that number on the board, so it works here too.
        const roomId = res.data.roomId ?? (/^[1-9]\d*$/.test(wanted) ? wanted : undefined);
        if (roomId === undefined) {
            setJoinError(`There is no room called "${wanted}"`);
            return;
        }
        
        // Store user name in localStorage
        if (userName.trim()) {
          localStorage.setItem('userName', userName.trim());
        }
        
        Router.push(getCanvasPath(roomId));
    }catch{
      setJoinError("Couldn't look up the room. Please try again.");
    }
  }


  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="relative max-w-md w-full space-y-8 bg-white p-8 rounded-xl shadow-lg">
        <SignOutButton className="absolute top-3 right-3 flex items-center space-x-1.5 px-2 py-1.5 rounded-md text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors" />
        <div className="text-center">
          <div className="flex justify-center">
            <PenLine className="h-12 w-12 text-indigo-600" />
          </div>
          <h2 className="mt-6 text-3xl font-bold text-gray-900">
            Collaborative Drawing
          </h2>
          <p className="mt-2 text-sm text-gray-600">
            Create or join a room to start drawing together
          </p>
        </div>

        {/* AI Tools Navigation */}
        {AI_ENABLED && (
        <div className="text-center mb-6">
          <button
            onClick={() => Router.push("/ai-tools")}
            className="inline-flex items-center px-4 py-2 bg-gradient-to-r from-purple-600 to-blue-600 text-white text-sm font-medium rounded-lg hover:from-purple-700 hover:to-blue-700 transition-all duration-200 transform hover:scale-105"
          >
            <Brain className="w-4 h-4 mr-2" />
            <Sparkles className="w-4 h-4 mr-2" />
            Try AI Tools
          </button>
        </div>
        )}

        <div className="mt-8 space-y-6">
            <input type="text" id="userName"
                value={userName}
                onChange={(e) => setUserName(e.target.value)} 
                placeholder="Enter Your Name (optional)" 
                className="w-full flex justify-center py-3 px-4 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-black bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
            />
            <input type="text" id="name"
                value={name}
                onChange={(e) => setName(e.target.value)} 
                placeholder="Enter Room Name" 
                className="w-full flex justify-center py-3 px-4 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-black bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
            />
          <button
            onClick={createRoom}
            className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            Create New Room
          </button>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-300" />
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-2 bg-white text-gray-500">Or join existing</span>
            </div>
          </div>

          <form onSubmit={joinRoom} className="space-y-4">
            <div>
              <label htmlFor="roomId" className="sr-only">
                Room name or number
              </label>
              <input
                type="text"
                id="roomId"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="Enter room name or number"
                className="appearance-none relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 rounded-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10 sm:text-sm"
              />
              {joinError && <p role="alert" className="mt-2 text-sm text-red-600 break-words">{joinError}</p>}
            </div>

            <button
              type="submit"
              className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
            >
              Join Room
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default Home;