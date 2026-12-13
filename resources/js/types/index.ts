import { LucideIcon } from 'lucide-react';

export interface Auth {
    /**
     * Null for a guest, and the shared prop says so on every page: HandleInertiaRequests has
     * always sent null here. The type claimed otherwise, which is why the sidebar could not be
     * rendered to a logged-out visitor without reading `.name` off nothing - the bug that had to
     * be fixed before /cards could be opened up.
     */
    user: User | null;
    roles?: string[];
    permissions?: string[];
    is_admin?: boolean;
    has_password?: boolean;
}

export interface BreadcrumbItem {
    title: string;
    href: string;
}

export interface NavItem {
    title: string;
    url: string;
    icon?: LucideIcon | null;
    isActive?: boolean;
}

export interface SharedData {
    name: string;
    quote: { message: string; author: string };
    auth: Auth;
    turnstile?: { enabled: boolean; site_key: string | null };
    flash?: { status?: string | null; success?: string | null; error?: string | null };
    [key: string]: unknown;
}

export interface User {
    id: number;
    name: string;
    email: string;
    avatar?: string;
    /** The handle every card is generated from, so the public card page can tell whose it is. */
    github_login?: string | null;
    email_verified_at: string | null;
    created_at: string;
    updated_at: string;
    [key: string]: unknown; // This allows for additional properties...
}
