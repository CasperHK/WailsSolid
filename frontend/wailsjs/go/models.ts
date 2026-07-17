export namespace main {
	
	export class NASAuthStatus {
	    authenticated: boolean;
	    username: string;
	    lastError: string;
	
	    static createFrom(source: any = {}) {
	        return new NASAuthStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.authenticated = source["authenticated"];
	        this.username = source["username"];
	        this.lastError = source["lastError"];
	    }
	}
	export class NASCredentials {
	    username: string;
	    password: string;
	
	    static createFrom(source: any = {}) {
	        return new NASCredentials(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.username = source["username"];
	        this.password = source["password"];
	    }
	}

}

