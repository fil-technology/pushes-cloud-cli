#!/usr/bin/env node
export type CliConfig = {
    apiUrl: string;
    token?: string;
};
type Io = {
    stdout: (text: string) => void;
    stderr: (text: string) => void;
    fetch: typeof fetch;
    home: string;
};
export declare function main(args?: string[], io?: Io): Promise<number>;
export {};
