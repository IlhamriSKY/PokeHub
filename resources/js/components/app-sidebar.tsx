import { NavMain } from '@/components/nav-main';
import { NavUser } from '@/components/nav-user';
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { type NavItem, type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Activity, IdCard, Images, Search, ShieldCheck, Users } from 'lucide-react';
import AppLogo from './app-logo';

export function AppSidebar() {
    const { props, url } = usePage<SharedData>();
    const auth = props.auth;

    // Read off the URL, not the session: no second source of truth to drift.
    const adminMode = auth?.is_admin && url.startsWith('/admin');
    const signedIn = !!auth?.user;

    /*
     * A guest sees the gallery and nothing else. /cards is public now, so this sidebar renders to
     * people with no dashboard to go to, and offering "My card" to one of them is a link that
     * bounces straight to the sign-in - a dead end dressed as a destination. The way in is at the
     * bottom of the sidebar instead, where an account menu would be (NavUser).
     */
    const visitorNavItems: NavItem[] = [
        ...(signedIn ? [{ title: 'My card', url: '/dashboard', icon: IdCard }] : []),
        { title: 'Public cards', url: '/cards', icon: Search },
    ];

    const mainNavItems: NavItem[] = adminMode
        ? [
              { title: 'Admin', url: '/admin', icon: ShieldCheck },
              { title: 'Users', url: '/admin/users', icon: Users },
              { title: 'Cards', url: '/admin/cards', icon: IdCard },
              { title: 'Card assets', url: '/admin/assets', icon: Images },
              { title: 'Activity log', url: '/admin/activity', icon: Activity },
          ]
        : visitorNavItems;

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" asChild>
                            <Link href={signedIn ? '/dashboard' : '/'} prefetch>
                                <AppLogo />
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent>
                <NavMain items={mainNavItems} />
            </SidebarContent>

            <SidebarFooter>
                {auth?.is_admin && (
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton asChild tooltip={adminMode ? 'Back to user view' : 'Switch to admin'}>
                                <Link href={adminMode ? '/dashboard' : '/admin'}>
                                    {adminMode ? <IdCard /> : <ShieldCheck />}
                                    <span>{adminMode ? 'Back to user view' : 'Switch to admin'}</span>
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    </SidebarMenu>
                )}
                <NavUser />
            </SidebarFooter>
        </Sidebar>
    );
}
