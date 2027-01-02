declare module "better-sqlite3" {
  class Database {
    constructor(filename: string | { readonly mode: string })
    prepare(sql: string): { run(...args: any[]): any; get(...args: any[]): any; all(...args: any[]): any[] }
    close(): void
  }
  export default Database
}
