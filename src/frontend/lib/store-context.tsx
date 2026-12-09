"use client";
import { createContext, useContext } from "react";
export type StoreOption={id:string;name:string;isPrimary:boolean};
type StoreContextValue={stores:StoreOption[];activeStoreId:string;setActiveStoreId:(id:string)=>void};
export const ActiveStoreContext=createContext<StoreContextValue>({stores:[],activeStoreId:"",setActiveStoreId:()=>{}});
export function useActiveStore(){return useContext(ActiveStoreContext)}
