import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { UserInfo } from '@/components/user-info';
import { UserMenuContent } from '@/components/user-menu-content';
import { useIsMobile } from '@/hooks/use-mobile';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { ChevronsUpDown, LogIn } from 'lucide-react';

export function NavUser() {
    const { auth } = usePage<SharedData>().props;
    const { state } = useSidebar();
    const isMobile = useIsMobile();

    /*
     * A guest gets the way in rather than a menu of their own account, because the sidebar is no
     * longer signed-in-only: /cards renders it to anybody. Below the two hooks, not above them,
     * so signing in cannot change how many this component called.
     *
     * It says what signing in BUYS rather than just naming the door. A visitor who got here from
     * the landing page has already been told they need no account to look, so "Sign in" on its own
     * is an offer with nothing behind it - claiming your own card and regenerating it are the two
     * things it actually unlocks, and they are the reason to press this.
     *
     * Two lines in the same `size="lg"` slot the account menu uses when there is one, so the
     * footer does not change height on sign-in. Collapsed to icons the sidebar hides the text and
     * the tooltip carries the whole sentence.
     *
     * The same destination the landing header offers - /login is the landing page with the panel
     * open - so arriving at the gallery from the hero and pressing this lands where it did before.
     */
    if (!auth.user) {
        return (
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton asChild size="lg" tooltip="Sign in to claim or regenerate your card">
                        <Link href="/login">
                            <LogIn className="size-4" />
                            <div className="grid flex-1 text-left text-sm leading-tight">
                                <span className="truncate font-medium">Sign in</span>
                                <span className="text-muted-foreground truncate text-xs">Claim or regenerate your card</span>
                            </div>
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        );
    }

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton size="lg" className="text-sidebar-accent-foreground data-[state=open]:bg-sidebar-accent group">
                            <UserInfo user={auth.user} />
                            <ChevronsUpDown className="ml-auto size-4" />
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
                        align="end"
                        side={isMobile ? 'bottom' : state === 'collapsed' ? 'left' : 'bottom'}
                    >
                        <UserMenuContent user={auth.user} />
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}
