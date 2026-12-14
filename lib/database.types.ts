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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      ai_item_cache: {
        Row: {
          category: string
          created_at: string
          normalized_name: string
          source: string
        }
        Insert: {
          category: string
          created_at?: string
          normalized_name: string
          source?: string
        }
        Update: {
          category?: string
          created_at?: string
          normalized_name?: string
          source?: string
        }
        Relationships: []
      }
      email_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string | null
          email: string
          group_id: string
          group_invite_id: string
          id: string
          invited_by: string
          mailersend_message_id: string | null
          mailersend_status: string | null
          sent_at: string | null
          status: string | null
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string | null
          email: string
          group_id: string
          group_invite_id: string
          id?: string
          invited_by: string
          mailersend_message_id?: string | null
          mailersend_status?: string | null
          sent_at?: string | null
          status?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string | null
          email?: string
          group_id?: string
          group_invite_id?: string
          id?: string
          invited_by?: string
          mailersend_message_id?: string | null
          mailersend_status?: string | null
          sent_at?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_invites_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_invites_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_invites_group_invite_id_fkey"
            columns: ["group_invite_id"]
            isOneToOne: false
            referencedRelation: "group_invites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      group_deletion_requests: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string | null
          group_id: string
          id: string
          requested_by: string
          status: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          group_id: string
          id?: string
          requested_by: string
          status?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          group_id?: string
          id?: string
          requested_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_deletion_requests_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_deletion_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_deletion_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      group_invites: {
        Row: {
          created_at: string | null
          current_uses: number | null
          expires_at: string
          group_id: string
          id: string
          invite_token: string
          invited_by: string
          is_active: boolean | null
          max_uses: number | null
          updated_at: string | null
          for_person_id: string | null
        }
        Insert: {
          created_at?: string | null
          current_uses?: number | null
          expires_at?: string
          group_id: string
          id?: string
          invite_token: string
          invited_by: string
          is_active?: boolean | null
          max_uses?: number | null
          updated_at?: string | null
          for_person_id?: string | null
        }
        Update: {
          created_at?: string | null
          current_uses?: number | null
          expires_at?: string
          group_id?: string
          id?: string
          invite_token?: string
          invited_by?: string
          is_active?: boolean | null
          max_uses?: number | null
          updated_at?: string | null
          for_person_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_invites_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          created_at: string | null
          group_id: string
          id: string
          person_id: string
        }
        Insert: {
          created_at?: string | null
          group_id: string
          id?: string
          person_id: string
        }
        Update: {
          created_at?: string | null
          group_id?: string
          id?: string
          person_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          created_at: string | null
          created_by: string
          currency: string
          enable_cute_icons: boolean
          approve_new_members: boolean
          group_type: string
          id: string
          is_archived: boolean | null
          name: string
          trip_end_date: string | null
          trip_start_date: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          created_by: string
          currency?: string
          enable_cute_icons?: boolean
          approve_new_members?: boolean
          group_type: string
          id?: string
          is_archived?: boolean | null
          name: string
          trip_end_date?: string | null
          trip_start_date?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string
          currency?: string
          enable_cute_icons?: boolean
          approve_new_members?: boolean
          group_type?: string
          id?: string
          is_archived?: boolean | null
          name?: string
          trip_end_date?: string | null
          trip_start_date?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_sources: {
        Row: {
          created_at: string | null
          created_by: string | null
          details: Json | null
          id: string
          is_active: boolean | null
          name: string
          type: string
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          details?: Json | null
          id?: string
          is_active?: boolean | null
          name: string
          type: string
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          details?: Json | null
          id?: string
          is_active?: boolean | null
          name?: string
          type?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_sources_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["clerk_user_id"]
          },
        ]
      }
      people: {
        Row: {
          auth_user_id: string | null
          avatar_url: string
          clerk_user_id: string | null
          created_at: string | null
          email: string | null
          id: string
          is_claimed: boolean
          name: string
          source: string
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          auth_user_id?: string | null
          avatar_url: string
          clerk_user_id?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          is_claimed?: boolean
          name: string
          source?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          auth_user_id?: string | null
          avatar_url?: string
          clerk_user_id?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          is_claimed?: boolean
          name?: string
          source?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      recurring_expenses: {
        Row: {
          active: boolean
          amount: number
          created_at: string
          created_by: string | null
          description: string
          frequency: string
          group_id: string
          id: string
          next_date: string
          paid_by_id: string
          payers: Json | null
          payment_source_id: string | null
          posted_count: number
          split_mode: string
          split_participants: Json
          start_date: string
          stopped_reason: string | null
          tag: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      expense_comments: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          group_id: string
          id: string
          transaction_id: string
        }
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          group_id?: string
          id?: string
          transaction_id: string
        }
        Update: never
        Relationships: []
      }
      transaction_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          group_id: string
          id: string
          new_values: Json
          old_values: Json
          transaction_id: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          group_id: string
          id?: string
          new_values: Json
          old_values: Json
          transaction_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          group_id?: string
          id?: string
          new_values?: Json
          old_values?: Json
          transaction_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          comment: string | null
          created_at: string | null
          created_by: string
          date: string
          description: string
          group_id: string
          id: string
          paid_by_id: string
          payers: Json | null
          payment_source_id: string | null
          split_mode: string
          split_participants: Json
          tag: string
          type: string
          updated_at: string | null
          recurring_id?: string | null
        }
        Insert: {
          amount: number
          comment?: string | null
          created_at?: string | null
          created_by?: string
          date: string
          description: string
          group_id: string
          id?: string
          paid_by_id: string
          payers?: Json | null
          payment_source_id?: string | null
          split_mode: string
          split_participants: Json
          tag: string
          type?: string
          updated_at?: string | null
        }
        Update: {
          amount?: number
          comment?: string | null
          created_at?: string | null
          created_by?: string
          date?: string
          description?: string
          group_id?: string
          id?: string
          paid_by_id?: string
          payers?: Json | null
          payment_source_id?: string | null
          split_mode?: string
          split_participants?: Json
          tag?: string
          type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_paid_by_id_fkey"
            columns: ["paid_by_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_payment_source_id_fkey"
            columns: ["payment_source_id"]
            isOneToOne: false
            referencedRelation: "payment_sources"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_group: { Args: { p_group_id: string }; Returns: undefined }
      leave_group: { Args: { p_group_id: string }; Returns: undefined }
      settle_up: {
        Args: {
          p_amount_minor: number
          p_comment?: string | null
          p_date: string
          p_description: string
          p_expected_payer_balance_minor: number
          p_expected_receiver_balance_minor: number
          p_group_id: string
          p_payer_id: string
          p_payment_source_id?: string | null
          p_receiver_id: string
          p_transaction_id: string
        }
        Returns: {
          amount: number
          comment: string | null
          created_at: string | null
          created_by: string
          date: string
          description: string
          group_id: string
          id: string
          paid_by_id: string
          payers: Json | null
          payment_source_id: string | null
          split_mode: string
          split_participants: Json
          tag: string
          type: string
          updated_at: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "transactions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_person_by_email: {
        Args: { p_clerk_id: string; p_email: string; p_name: string }
        Returns: {
          auth_user_id: string | null
          avatar_url: string
          clerk_user_id: string | null
          created_at: string | null
          email: string | null
          id: string
          is_claimed: boolean
          name: string
          source: string
          updated_at: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "people"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      find_person_by_email: {
        Args: { p_email: string }
        Returns: {
          id: string
          is_claimed: boolean
          name: string
        }[]
        SetofOptions: {
          from: "*"
          to: "people"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_my_group: {
        Args: {
          p_name: string
          p_currency: string
          p_group_type: string
          p_trip_start?: string | null
          p_trip_end?: string | null
          p_enable_cute_icons?: boolean
        }
        Returns: unknown
      }
      /** Exact-token invite preview (anon + authenticated). Phase B. */
      get_invite_preview: { Args: { p_token: string }; Returns: Json }
      /** JWT-bound invite accept. Kept for installed apps; it calls join_group. */
      accept_group_invite: { Args: { p_token: string; p_seat_id?: string | null }; Returns: Json }
      /** The one way into a group: plain join, owner-made name link, or a request for the owner. */
      join_group: { Args: { p_token: string; p_name_id?: string | null }; Returns: Json }
      /** Owner approves or declines a join request. */
      decide_join_request: { Args: { p_request_id: string; p_approve: boolean }; Returns: Json }
      /** The caller's own join requests, pending or declined. */
      my_join_requests: { Args: Record<string, never>; Returns: Json }
      /** Caller cancels or clears one of their own join requests. */
      dismiss_join_request: { Args: { p_request_id: string }; Returns: Json }
      /** Owner switches off every link of the group. */
      reset_group_links: { Args: { p_group_id: string }; Returns: Json }
      /** Owner turns "approve new members" on or off. */
      set_group_join_approval: { Args: { p_group_id: string; p_required: boolean }; Returns: Json }
      /** Owner-only list of pending "that's me" requests for name-only members. */
      list_group_seat_claims: { Args: { p_group_id: string }; Returns: Json }
      /** Turn repeat on for an expense; it becomes the first copy. Returns the series id. */
      start_recurring_expense: { Args: { p_transaction_id: string; p_frequency: string }; Returns: string }
      /** Stop a series. Copies already added stay. */
      stop_recurring_expense: { Args: { p_recurring_id: string }; Returns: undefined }
      /** Add every copy that has come due in a group. Returns how many were added. */
      post_due_recurring_expenses: { Args: { p_group_id: string }; Returns: number }
      approve_group_seat_claim: { Args: { p_claim_id: string }; Returns: Json }
      reject_group_seat_claim: { Args: { p_claim_id: string }; Returns: Json }
      /** Strip identity from the caller's people row. Play / GDPR. */
      anonymize_my_account: { Args: Record<string, never>; Returns: Json }
      ensure_my_person: { Args: { p_email?: string; p_name: string }; Returns: unknown }
      create_unclaimed_person: {
        Args: { p_avatar_url?: string; p_email?: string; p_name: string }
        Returns: {
          auth_user_id: string | null
          avatar_url: string
          clerk_user_id: string | null
          created_at: string | null
          email: string | null
          id: string
          is_claimed: boolean
          name: string
          source: string
          updated_at: string | null
          user_id: string | null
        }[]
      }

    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
