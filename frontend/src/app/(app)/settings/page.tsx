"use client";

import * as React from "react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import {
  User,
  Bell,
  Lock,
  Sun,
  Moon,
  Monitor,
  CheckCircle2,
  AlertCircle,
  GraduationCap,
  Briefcase,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/auth/AuthProvider";
import { supabase } from "@/lib/supabase";
import { toFriendlyAuthError, toFriendlyProfileError } from "@/lib/friendly-error";
import { useMounted } from "@/hooks/use-mounted";

function ProfileForm({
  userId,
  initialName,
  initialDepartment,
  collegeId,
  email,
  onSaved,
}: {
  userId: string;
  initialName: string;
  initialDepartment: string;
  collegeId: string;
  email: string;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = React.useState(initialName);
  const [department, setDepartment] = React.useState(initialDepartment);
  const [isSaving, setIsSaving] = React.useState(false);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedDepartment = department.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      toast.error("Invalid name", {
        description: "Full name must be between 2 and 120 characters.",
      });
      return;
    }
    if (trimmedDepartment.length > 100) {
      toast.error("Invalid department", {
        description: "Department must be 100 characters or fewer.",
      });
      return;
    }
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: trimmedName,
          department: trimmedDepartment || null,
        })
        .eq("id", userId);

      if (error) {
        toast.error("Unable to save profile", {
          description: toFriendlyProfileError(
            error,
            "Could not save profile changes. Please try again."
          ),
        });
        return;
      }

      await onSaved();
      toast.success("Profile updated");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleProfileSave} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="settings-name" className="mono-label text-[10px]">
            Full Name
          </Label>
          <Input
            id="settings-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
            className="h-10 bg-background"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-email" className="mono-label text-[10px]">
            College Email (Read-Only)
          </Label>
          <Input
            id="settings-email"
            value={email}
            disabled
            className="h-10 cursor-not-allowed bg-secondary text-muted-foreground"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-collegeid" className="mono-label text-[10px]">
            Institutional ID (Read-Only)
          </Label>
          <Input
            id="settings-collegeid"
            value={collegeId}
            disabled
            className="h-10 cursor-not-allowed bg-secondary text-muted-foreground"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-dept" className="mono-label text-[10px]">
            Department
          </Label>
          <Input
            id="settings-dept"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            maxLength={100}
            className="h-10 bg-background"
          />
        </div>
      </div>

      <div className="pt-2 flex justify-end">
        <Button type="submit" size="sm" disabled={isSaving} className="h-10 cursor-pointer">
          {isSaving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const { profile, refreshProfile, updatePassword } = useAuth();
  const role = profile?.role ?? "student";
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();

  // Notification toggles
  const [notifPreferences, setNotifPreferences] = React.useState({
    announcements: true,
    events: true,
    requests: true,
    campusFind: false,
  });

  // Password fields
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = React.useState(false);

  const handleTogglePreference = (key: keyof typeof notifPreferences) => {
    setNotifPreferences((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      toast.info(`Notification preference updated`);
      return next;
    });
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match");
      return;
    }

    setPasswordError(null);
    setIsUpdatingPassword(true);

    try {
      const { error } = await updatePassword(newPassword);
      if (error) {
        setPasswordError(
          toFriendlyAuthError(error, "Unable to update password right now.")
        );
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated");
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-8 animate-entrance">
      {/* Page Title */}
      <div className="space-y-1 border-b border-border pb-4">
        <p className="eyebrow">Account and preferences</p>
        <h1 className="page-title mt-4">Profile and settings.</h1>
        <p className="lede mt-3">
          Manage your personal information, notification channels and appearance.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-x-10 gap-y-0 xl:grid-cols-2">
        {/* Section 1: Profile Information */}
        <Card className="settings-section xl:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 font-serif text-[18px] font-normal tracking-[-0.01em]">
                  <User className="h-4 w-4" />
                  <span>Institutional Profile</span>
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Your identity verified against campus records.
                </CardDescription>
              </div>
              <Badge
                variant="outline"
                className="gap-1.5 border-accent-foreground/35 text-accent-foreground"
              >
                {role === "student" && <GraduationCap className="h-3.5 w-3.5" />}
                {role === "faculty" && <Briefcase className="h-3.5 w-3.5" />}
                {role === "admin" && <ShieldCheck className="h-3.5 w-3.5" />}
                <span>Role: {role}</span>
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {profile && (
              <ProfileForm
                key={profile.id}
                userId={profile.id}
                initialName={profile.full_name}
                initialDepartment={profile.department ?? ""}
                collegeId={profile.id.slice(0, 8).toUpperCase()}
                email={profile.email}
                onSaved={refreshProfile}
              />
            )}
          </CardContent>
        </Card>

        {/* Section 2: Appearance & Theme */}
        <Card className="settings-section">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-[18px] font-normal tracking-[-0.01em]">
              <Sun className="h-4 w-4" />
              <span>Appearance & Theme</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Select your interface color mode. This preference applies across AI Campus OS.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { key: "light", label: "Light", desc: "Warm stone paper", Icon: Sun },
                { key: "dark", label: "Dark", desc: "Deep graphite contrast", Icon: Moon },
                { key: "system", label: "System", desc: "Sync with device", Icon: Monitor },
              ].map(({ key, label, desc, Icon }) => {
                const isActive = mounted && theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTheme(key)}
                    className={`flex flex-col items-start gap-2 border p-4 text-left transition-colors ${
                      isActive
                        ? "border-accent-foreground bg-transparent"
                        : "border-border bg-transparent hover:bg-secondary/50"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <Icon className={`size-4 ${isActive ? "text-accent-foreground" : "text-muted-foreground"}`} />
                      {isActive && <CheckCircle2 className="size-4 text-accent-foreground" />}
                    </div>
                    <div>
                      <span className="text-[13px] font-medium text-foreground">
                        {label}
                      </span>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Notification Preferences */}
        <Card className="settings-section xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-[18px] font-normal tracking-[-0.01em]">
              <Bell className="h-4 w-4" />
              <span>Notification Preferences</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Choose which campus communications trigger alerts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 divide-y divide-border/60">
            {[
              {
                id: "announcements",
                title: "Official Announcements",
                desc: "High-priority notices from registrar, academic affairs, and campus security.",
              },
              {
                id: "events",
                title: "Campus Events & Deadlines",
                desc: "Reminders for scheduled colloquiums, hackathons, and RSVPs.",
              },
              {
                id: "requests",
                title: "Service Request Updates",
                desc: "Ticket progress updates from facilities, IT, and maintenance.",
              },
              {
                id: "campusFind",
                title: "CampusFind Matching Alerts",
                desc: "Notifications when lost or found item reports match your query.",
              },
            ].map((item, idx) => {
              const checked = notifPreferences[item.id as keyof typeof notifPreferences];
              return (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-4 ${idx > 0 ? "pt-4" : ""}`}
                >
                  <div className="space-y-0.5 max-w-lg">
                    <span className="mono-label text-[10px] text-foreground">
                      {item.title}
                    </span>
                    <p className="text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() =>
                      handleTogglePreference(item.id as keyof typeof notifPreferences)
                    }
                    aria-label={`Toggle ${item.title}`}
                    className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center border p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                      checked ? "border-primary bg-primary" : "border-border bg-transparent"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block size-[18px] transform bg-background transition-transform ${
                        checked ? "translate-x-[16px]" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Section 4: Change Password */}
        <Card className="settings-section xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-serif text-[18px] font-normal tracking-[-0.01em]">
              <Lock className="h-4 w-4" />
              <span>Change Password</span>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Update your college account password.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordChange} className="space-y-4 max-w-lg">
              <div className="space-y-2">
                <Label htmlFor="new-pwd" className="mono-label text-[10px]">
                  New Password
                </Label>
                <Input
                  id="new-pwd"
                  type="password"
                  autoComplete="new-password"
                  placeholder="••••••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-10 bg-background"
                />
                <p className="text-[11px] text-muted-foreground">At least 8 characters.</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm-pwd" className="mono-label text-[10px]">
                  Confirm New Password
                </Label>
                <Input
                  id="confirm-pwd"
                  type="password"
                  autoComplete="new-password"
                  placeholder="••••••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-10 bg-background"
                />
              </div>

              {passwordError && (
                <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{passwordError}</span>
                </p>
              )}

              <div className="pt-2">
                <Button type="submit" size="sm" disabled={isUpdatingPassword} className="h-10 cursor-pointer">
                  {isUpdatingPassword ? "Updating..." : "Update Password"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
