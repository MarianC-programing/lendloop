"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
import { Dashboard } from "./dashboard";
import { PublicTools } from "./public-tools";
import { Button } from "./ui";

export function Home() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16">
      <header className="flex items-center justify-between py-5">
        <span className="text-xl font-semibold tracking-tight">
          Lend<span className="text-emerald-700">Loop</span>
        </span>
        {isAuthenticated ? (
          <UserButton />
        ) : (
          !isLoading && (
            <SignInButton mode="modal">
              <Button variant="secondary">Sign in</Button>
            </SignInButton>
          )
        )}
      </header>

      {isLoading ? (
        <p className="py-20 text-center text-sm text-stone-500">Loading…</p>
      ) : isAuthenticated ? (
        <Dashboard />
      ) : (
        <main>
          <section className="py-14 text-center">
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Borrow what you need.
              <br />
              <span className="text-emerald-700">Lend what you don’t.</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-stone-600">
              LendLoop is a neighborhood tool-lending board. List the tools gathering dust in your garage and borrow
              the ones you only need once.
            </p>
            <div className="mt-8">
              <SignInButton mode="modal">
                <Button className="px-6 py-3 text-base">Sign in to lend or borrow</Button>
              </SignInButton>
            </div>
          </section>
          <PublicTools />
        </main>
      )}
    </div>
  );
}
