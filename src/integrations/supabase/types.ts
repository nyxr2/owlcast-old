export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activity_logs: {
        Row: {
          account_id: string | null
          account_username: string
          campaign_id: string | null
          campaign_name: string
          channel_id: string
          created_at: string
          detail: string
          id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          account_username?: string
          campaign_id?: string | null
          campaign_name?: string
          channel_id?: string
          created_at?: string
          detail?: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          account_id?: string | null
          account_username?: string
          campaign_id?: string | null
          campaign_name?: string
          channel_id?: string
          created_at?: string
          detail?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_logs_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "discord_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_logs_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          account_id: string
          auto_pause_on_error: boolean
          content_mode: string
          created_at: string
          daily_window_enabled: boolean
          delay_unit: string
          delay_value: number
          delivery_mode: string
          dm_webhook_url: string
          failed_count: number
          id: string
          jitter_percent: number
          last_error: string
          messages: string[]
          name: string
          next_run_at: string | null
          sent_count: number
          sequence_index: number
          status: string
          target_channels: string[]
          typing_simulation: boolean
          updated_at: string
          user_id: string
          window_end: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          auto_pause_on_error?: boolean
          content_mode?: string
          created_at?: string
          daily_window_enabled?: boolean
          delay_unit?: string
          delay_value?: number
          delivery_mode?: string
          dm_webhook_url?: string
          failed_count?: number
          id?: string
          jitter_percent?: number
          last_error?: string
          messages?: string[]
          name: string
          next_run_at?: string | null
          sent_count?: number
          sequence_index?: number
          status?: string
          target_channels?: string[]
          typing_simulation?: boolean
          updated_at?: string
          user_id: string
          window_end?: string
          window_start?: string
        }
        Update: {
          account_id?: string
          auto_pause_on_error?: boolean
          content_mode?: string
          created_at?: string
          daily_window_enabled?: boolean
          delay_unit?: string
          delay_value?: number
          delivery_mode?: string
          dm_webhook_url?: string
          failed_count?: number
          id?: string
          jitter_percent?: number
          last_error?: string
          messages?: string[]
          name?: string
          next_run_at?: string | null
          sent_count?: number
          sequence_index?: number
          status?: string
          target_channels?: string[]
          typing_simulation?: boolean
          updated_at?: string
          user_id?: string
          window_end?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "discord_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_accounts: {
        Row: {
          auto_reply_cooldown_min: number
          auto_reply_enabled: boolean
          auto_reply_message: string
          avatar_url: string
          created_at: string
          discord_user_id: string
          global_name: string
          id: string
          status: string
          token_encrypted: string
          token_masked: string
          updated_at: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          auto_reply_cooldown_min?: number
          auto_reply_enabled?: boolean
          auto_reply_message?: string
          avatar_url?: string
          created_at?: string
          discord_user_id?: string
          global_name?: string
          id?: string
          status?: string
          token_encrypted: string
          token_masked: string
          updated_at?: string
          user_id: string
          username: string
        }
        Update: {
          auto_reply_cooldown_min?: number
          auto_reply_enabled?: boolean
          auto_reply_message?: string
          avatar_url?: string
          created_at?: string
          discord_user_id?: string
          global_name?: string
          id?: string
          status?: string
          token_encrypted?: string
          token_masked?: string
          updated_at?: string
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar: string
          bound_ip: string
          created_at: string
          daily_limit: number
          daily_sent: number
          daily_sent_date: string
          email: string
          expires_at: string | null
          id: string
          language: string
          name: string
          plan: string
          revoked: boolean
          referral_code: string
          referred_by: string
          suspended_until: string | null
          suspension_reason: string
          access_until: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar?: string
          bound_ip?: string
          created_at?: string
          daily_limit?: number
          daily_sent?: number
          daily_sent_date?: string
          email: string
          expires_at?: string | null
          id: string
          language?: string
          name?: string
          plan?: string
          revoked?: boolean
          referral_code?: string
          referred_by?: string
          suspended_until?: string | null
          suspension_reason?: string
          access_until?: string | null
          updated_at?: string
        }
        Update: {
          avatar?: string
          bound_ip?: string
          created_at?: string
          daily_limit?: number
          daily_sent?: number
          daily_sent_date?: string
          email?: string
          expires_at?: string | null
          id?: string
          language?: string
          name?: string
          plan?: string
          revoked?: boolean
          referral_code?: string
          referred_by?: string
          suspended_until?: string | null
          suspension_reason?: string
          access_until?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      tickets: {
        Row: {
          admin_reply: string
          category: string
          created_at: string
          email: string
          granted_password_encrypted: string
          id: string
          message: string
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_reply?: string
          category?: string
          created_at?: string
          email: string
          granted_password_encrypted?: string
          id: string
          message: string
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          admin_reply?: string
          category?: string
          created_at?: string
          email?: string
          granted_password_encrypted?: string
          id?: string
          message?: string
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
